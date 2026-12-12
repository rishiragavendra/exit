// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {IAccount} from "account-abstraction/interfaces/IAccount.sol";
import {UserOperation} from "account-abstraction/interfaces/UserOperation.sol";
import {WebAuthn} from "webauthn-sol/WebAuthn.sol";
import {EIP712} from "solady/utils/EIP712.sol";
import {ECDSA} from "solady/utils/ECDSA.sol";

interface IERC20Balance {
    function balanceOf(address) external view returns (uint256);
}

/// @title ExitAccount
/// @notice ERC-4337 (EntryPoint v0.6) passkey smart account for the EXIT. testnet prototype.
///
/// Two key roles, both WebAuthn P-256 passkeys:
///   APP  - everyday key on the main app origin. May only call `executeApp` (token transfers and escrow
///          actions under a contract-enforced daily limit) and a few safety functions.
///   EXIT - independent backup key registered on a separate origin. Unrestricted: withdraw, manage keys,
///          prove the exit (`proveExit`), cancel recovery.
///
/// Role checks happen in validation (who signed may call which entry function). Spending limits, proof
/// freshness and timelocks are enforced in the execution phase, so validation never reads
/// block.timestamp or foreign storage (keeps the account compatible with ERC-7562 bundlers).
///
/// Design derived from Coinbase Smart Wallet (MIT) and verifies signatures with base/webauthn-sol v1.0.0.
/// Not audited. Testnet / synthetic data only.
contract ExitAccount is IAccount, EIP712 {
    // ------------------------------------------------------------------ types
    enum Role {
        NONE,
        APP,
        EXIT
    }

    struct Key {
        uint256 x;
        uint256 y;
        Role role;
        bool active;
        bool quarantined;
        uint64 addedAt;
    }

    struct Call {
        address target;
        uint256 value;
        bytes data;
    }

    struct Params {
        uint256 starterLimit; // APP daily limit without a fresh exit proof (token units)
        uint256 provenLimit; // APP daily limit with a fresh exit proof
        uint256 instantExitCap; // balance at or below which a first EXIT key is added without delay
        uint64 proofTtl; // how long an exit proof stays fresh
        uint64 exitAddDelay; // delay for adding the first EXIT key when balance > instantExitCap
        uint64 recoveryDelay; // delay between an OTP-started recovery and finalization
    }

    struct Pending {
        uint256 x;
        uint256 y;
        uint64 executeAfter; // 0 = none
    }

    struct Status {
        uint256 appKeys;
        bool hasExitKey;
        uint256 exitKeyIndex;
        uint64 lastProofAt;
        bool proofFresh;
        uint64 proofExpiresAt;
        uint256 dailyLimit;
        uint256 spentToday;
        uint64 pendingExitAfter;
        uint64 pendingRecoveryAfter;
        uint256 balance;
        uint256 recoveryNonce;
    }

    // -------------------------------------------------------------- constants
    bytes32 public constant RECOVERY_TYPEHASH =
        keccak256("Recovery(address account,uint256 x,uint256 y,uint256 nonce,uint256 deadline)");

    // ------------------------------------------------------------- immutables
    address public immutable entryPoint;
    address public immutable token;
    address public immutable escrow;
    address public immutable verifier;
    uint256 public immutable starterLimit;
    uint256 public immutable provenLimit;
    uint256 public immutable instantExitCap;
    uint64 public immutable proofTtl;
    uint64 public immutable exitAddDelay;
    uint64 public immutable recoveryDelay;

    // ---------------------------------------------------------------- storage
    bool private _initialized;
    uint256 public keyCount;
    mapping(uint256 => Key) private _keys;
    uint256 private _exitIndexPlusOne; // 0 = no active EXIT key
    uint64 public lastProofAt;
    uint64 public spendDay;
    uint256 private _spentInDay;
    Pending public pendingExit;
    Pending public pendingRecovery;
    uint256 public recoveryNonce;

    // ----------------------------------------------------------------- events
    event KeyAdded(uint256 indexed index, Role role, uint256 x, uint256 y);
    event KeyQuarantined(uint256 indexed index);
    event KeyRemoved(uint256 indexed index);
    event ExitKeyPending(uint256 x, uint256 y, uint64 executeAfter);
    event ExitKeyPendingCancelled();
    event ExitProven(uint256 indexed exitKeyIndex, uint64 timestamp);
    event ProofReset(string reason);
    event Spent(uint256 amount, uint256 spentToday, uint256 dailyLimit);
    event RecoveryStarted(uint256 x, uint256 y, uint64 executeAfter, uint256 nonce);
    event RecoveryCancelled(uint256 nonce);
    event RecoveryFinalized(uint256 indexed newKeyIndex, uint256 quarantinedKeys);

    // ----------------------------------------------------------------- errors
    error AlreadyInitialized();
    error NotEntryPoint();
    error NotAllowed();
    error DailyLimitExceeded(uint256 requested, uint256 remaining);
    error RecoveryPending();
    error NoPendingRecovery();
    error TooEarly(uint64 executeAfter);
    error ExitKeyExists();
    error NoPendingExitKey();
    error InvalidKey();
    error BadAttestation();
    error Expired();
    error LastExitKey();

    // -------------------------------------------------------------- selectors
    bytes4 private constant _TRANSFER = 0xa9059cbb; // transfer(address,uint256)
    bytes4 private constant _APPROVE = 0x095ea7b3; // approve(address,uint256)

    // ------------------------------------------------------------ construction
    constructor(address entryPoint_, address token_, address escrow_, address verifier_, Params memory p) {
        entryPoint = entryPoint_;
        token = token_;
        escrow = escrow_;
        verifier = verifier_;
        starterLimit = p.starterLimit;
        provenLimit = p.provenLimit;
        instantExitCap = p.instantExitCap;
        proofTtl = p.proofTtl;
        exitAddDelay = p.exitAddDelay;
        recoveryDelay = p.recoveryDelay;
        _initialized = true; // lock the implementation; clones start uninitialized
    }

    /// @notice Called once by the factory on a fresh clone with the first APP key.
    function initialize(uint256 appX, uint256 appY) external {
        if (_initialized) revert AlreadyInitialized();
        _initialized = true;
        _addKey(appX, appY, Role.APP);
    }

    receive() external payable {}

    // ----------------------------------------------------------- 4337 validation
    function validateUserOp(UserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        returns (uint256 validationData)
    {
        if (msg.sender != entryPoint) revert NotEntryPoint();

        (uint256 keyIndex, bytes memory sigData) = abi.decode(userOp.signature, (uint256, bytes));
        Key storage k = _keys[keyIndex];
        if (!k.active || k.role == Role.NONE) return 1;

        WebAuthn.WebAuthnAuth memory auth = abi.decode(sigData, (WebAuthn.WebAuthnAuth));
        if (!WebAuthn.verify(abi.encode(userOpHash), true, auth, k.x, k.y)) return 1;

        if (k.role == Role.APP) {
            if (userOp.callData.length < 4) revert NotAllowed();
            bytes4 sel = bytes4(userOp.callData[:4]);
            if (
                sel != this.executeApp.selector && sel != this.addExitKey.selector
                    && sel != this.cancelRecovery.selector && sel != this.cancelPendingExitKey.selector
            ) revert NotAllowed();
        }
        // EXIT keys are unrestricted.

        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            ok; // EntryPoint verifies the deposit.
        }
        return 0;
    }

    // ---------------------------------------------------------------- modifiers
    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert NotEntryPoint();
        _;
    }

    modifier onlyEntryPointOrSelf() {
        if (msg.sender != entryPoint && msg.sender != address(this)) revert NotEntryPoint();
        _;
    }

    // ------------------------------------------------------------ APP execution
    /// @notice The only spending entry point an APP key may use. Each call must be:
    ///  - token.transfer(to, amount)                  (counts against the daily limit)
    ///  - token.approve(escrow, amount)               (counts against the daily limit)
    ///  - any call to the escrow (deposit/claim/cancel/refund; the escrow only pulls from msg.sender)
    /// with zero native value. Paused while a recovery is pending.
    function executeApp(Call[] calldata calls) external onlyEntryPoint {
        if (pendingRecovery.executeAfter != 0) revert RecoveryPending();
        for (uint256 i; i < calls.length; ++i) {
            Call calldata c = calls[i];
            if (c.value != 0) revert NotAllowed();
            if (c.target == token) {
                if (c.data.length != 68) revert NotAllowed();
                bytes4 sel = bytes4(c.data[:4]);
                (address to, uint256 amount) = abi.decode(c.data[4:], (address, uint256));
                if (sel == _TRANSFER) {
                    if (to == address(0) || to == address(this)) revert NotAllowed();
                } else if (sel == _APPROVE) {
                    if (to != escrow) revert NotAllowed();
                } else {
                    revert NotAllowed();
                }
                _spend(amount);
            } else if (c.target != escrow) {
                revert NotAllowed();
            }
            _call(c.target, 0, c.data);
        }
    }

    // ----------------------------------------------------------- EXIT execution
    function execute(address target, uint256 value, bytes calldata data) external onlyEntryPointOrSelf {
        _call(target, value, data);
    }

    function executeBatch(Call[] calldata calls) external onlyEntryPointOrSelf {
        for (uint256 i; i < calls.length; ++i) {
            _call(calls[i].target, calls[i].value, calls[i].data);
        }
    }

    /// @notice Zero-value recovery rehearsal. Only an EXIT key can reach this (validation gate).
    function proveExit() external onlyEntryPointOrSelf {
        uint256 idx = _exitIndexPlusOne;
        if (idx == 0) revert InvalidKey();
        lastProofAt = uint64(block.timestamp);
        emit ExitProven(idx - 1, uint64(block.timestamp));
    }

    /// @notice EXIT-only: add another APP key (e.g. a new phone). Resets the proof.
    function addAppKey(uint256 x, uint256 y) external onlyEntryPointOrSelf {
        _addKey(x, y, Role.APP);
        _resetProof("app key added");
    }

    /// @notice EXIT-only: deactivate a key. The last EXIT key cannot be removed. Resets the proof.
    function removeKey(uint256 index) external onlyEntryPointOrSelf {
        Key storage k = _keys[index];
        if (!k.active) revert InvalidKey();
        if (k.role == Role.EXIT) revert LastExitKey();
        k.active = false;
        emit KeyRemoved(index);
        _resetProof("key removed");
    }

    // ------------------------------------------------------ EXIT key enrollment
    /// @notice APP or EXIT: register the independent EXIT key. Instant while the balance is at or below
    ///         `instantExitCap`, otherwise timelocked by `exitAddDelay`.
    function addExitKey(uint256 x, uint256 y) external onlyEntryPointOrSelf {
        if (_exitIndexPlusOne != 0) revert ExitKeyExists();
        if (x == 0 || y == 0) revert InvalidKey();
        if (IERC20Balance(token).balanceOf(address(this)) <= instantExitCap) {
            delete pendingExit;
            _addKey(x, y, Role.EXIT);
            _resetProof("exit key added");
        } else {
            uint64 after_ = uint64(block.timestamp) + exitAddDelay;
            pendingExit = Pending(x, y, after_);
            emit ExitKeyPending(x, y, after_);
        }
    }

    /// @notice Anyone: complete a timelocked EXIT key addition after its delay.
    function finalizeExitKey() external {
        Pending memory p = pendingExit;
        if (p.executeAfter == 0) revert NoPendingExitKey();
        if (block.timestamp < p.executeAfter) revert TooEarly(p.executeAfter);
        if (_exitIndexPlusOne != 0) revert ExitKeyExists();
        delete pendingExit;
        _addKey(p.x, p.y, Role.EXIT);
        _resetProof("exit key added");
    }

    function cancelPendingExitKey() external onlyEntryPointOrSelf {
        if (pendingExit.executeAfter == 0) revert NoPendingExitKey();
        delete pendingExit;
        emit ExitKeyPendingCancelled();
    }

    // ---------------------------------------------------------------- recovery
    /// @notice Anyone may submit; requires the verifier's EIP-712 attestation (issued after a phone OTP).
    ///         Starts a delayed, cancellable APP-key replacement. APP spending pauses; EXIT keeps working.
    function startRecovery(uint256 x, uint256 y, uint256 deadline, bytes calldata attestation) external {
        if (block.timestamp > deadline) revert Expired();
        if (pendingRecovery.executeAfter != 0) revert RecoveryPending();
        if (x == 0 || y == 0) revert InvalidKey();
        uint256 nonce = recoveryNonce;
        bytes32 digest =
            _hashTypedData(keccak256(abi.encode(RECOVERY_TYPEHASH, address(this), x, y, nonce, deadline)));
        if (ECDSA.recover(digest, attestation) != verifier) revert BadAttestation();
        recoveryNonce = nonce + 1;
        uint64 after_ = uint64(block.timestamp) + recoveryDelay;
        pendingRecovery = Pending(x, y, after_);
        emit RecoveryStarted(x, y, after_, nonce);
    }

    /// @notice APP or EXIT key: cancel a pending recovery.
    function cancelRecovery() external onlyEntryPointOrSelf {
        if (pendingRecovery.executeAfter == 0) revert NoPendingRecovery();
        delete pendingRecovery;
        emit RecoveryCancelled(recoveryNonce - 1);
    }

    /// @notice Anyone, after the delay: quarantine every old APP key, activate the new one, reset the proof.
    function finalizeRecovery() external {
        Pending memory p = pendingRecovery;
        if (p.executeAfter == 0) revert NoPendingRecovery();
        if (block.timestamp < p.executeAfter) revert TooEarly(p.executeAfter);
        delete pendingRecovery;
        uint256 n = keyCount;
        uint256 quarantined;
        for (uint256 i; i < n; ++i) {
            Key storage k = _keys[i];
            if (k.active && k.role == Role.APP) {
                k.active = false;
                k.quarantined = true;
                ++quarantined;
                emit KeyQuarantined(i);
            }
        }
        uint256 idx = _addKey(p.x, p.y, Role.APP);
        _resetProof("recovery finalized");
        emit RecoveryFinalized(idx, quarantined);
    }

    // ------------------------------------------------------------------- views
    function getKey(uint256 index) external view returns (Key memory) {
        return _keys[index];
    }

    function hasExitKey() public view returns (bool) {
        return _exitIndexPlusOne != 0;
    }

    function exitKeyIndex() external view returns (uint256) {
        if (_exitIndexPlusOne == 0) revert InvalidKey();
        return _exitIndexPlusOne - 1;
    }

    function proofFresh() public view returns (bool) {
        return _exitIndexPlusOne != 0 && lastProofAt != 0 && block.timestamp <= uint256(lastProofAt) + proofTtl;
    }

    function dailyLimit() public view returns (uint256) {
        if (pendingRecovery.executeAfter != 0) return 0;
        return proofFresh() ? provenLimit : starterLimit;
    }

    function spentToday() public view returns (uint256) {
        return spendDay == uint64(block.timestamp / 1 days) ? _spentInDay : 0;
    }

    function status() external view returns (Status memory s) {
        uint256 n = keyCount;
        for (uint256 i; i < n; ++i) {
            if (_keys[i].active && _keys[i].role == Role.APP) ++s.appKeys;
        }
        s.hasExitKey = _exitIndexPlusOne != 0;
        s.exitKeyIndex = s.hasExitKey ? _exitIndexPlusOne - 1 : type(uint256).max;
        s.lastProofAt = lastProofAt;
        s.proofFresh = proofFresh();
        s.proofExpiresAt = lastProofAt == 0 ? 0 : lastProofAt + proofTtl;
        s.dailyLimit = dailyLimit();
        s.spentToday = spentToday();
        s.pendingExitAfter = pendingExit.executeAfter;
        s.pendingRecoveryAfter = pendingRecovery.executeAfter;
        s.balance = IERC20Balance(token).balanceOf(address(this));
        s.recoveryNonce = recoveryNonce;
    }

    /// @notice EIP-712 digest the verifier signs for `startRecovery` (helper for off-chain signers).
    function recoveryDigest(uint256 x, uint256 y, uint256 nonce, uint256 deadline) external view returns (bytes32) {
        return _hashTypedData(keccak256(abi.encode(RECOVERY_TYPEHASH, address(this), x, y, nonce, deadline)));
    }

    // ---------------------------------------------------------------- internal
    function _addKey(uint256 x, uint256 y, Role role) internal returns (uint256 idx) {
        if (x == 0 || y == 0) revert InvalidKey();
        idx = keyCount++;
        _keys[idx] = Key(x, y, role, true, false, uint64(block.timestamp));
        if (role == Role.EXIT) _exitIndexPlusOne = idx + 1;
        emit KeyAdded(idx, role, x, y);
    }

    function _resetProof(string memory reason) internal {
        if (lastProofAt != 0) {
            lastProofAt = 0;
            emit ProofReset(reason);
        }
    }

    function _spend(uint256 amount) internal {
        uint64 today = uint64(block.timestamp / 1 days);
        if (spendDay != today) {
            spendDay = today;
            _spentInDay = 0;
        }
        uint256 limit = dailyLimit();
        uint256 spent = _spentInDay;
        uint256 remaining = limit > spent ? limit - spent : 0;
        if (amount > remaining) revert DailyLimitExceeded(amount, remaining);
        _spentInDay = spent + amount;
        emit Spent(amount, spent + amount, limit);
    }

    function _call(address target, uint256 value, bytes memory data) internal {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function _domainNameAndVersion() internal pure override returns (string memory, string memory) {
        return ("ExitAccount", "1");
    }
}

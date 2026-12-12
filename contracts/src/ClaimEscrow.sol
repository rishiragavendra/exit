// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {EIP712} from "solady/utils/EIP712.sol";
import {ECDSA} from "solady/utils/ECDSA.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";

interface IExitFactory {
    function isAccount(address) external view returns (bool);
}

interface IExitAccountView {
    function hasExitKey() external view returns (bool);
}

/// @title ClaimEscrow
/// @notice Holds test tokens sent to a phone number until the recipient claims them with an EXIT account.
///
/// - Nothing about the phone number is stored on chain: `idHash = keccak256(phoneE164 || linkSecret)`,
///   where the link secret only travels inside the claim link.
/// - Release needs a verifier EIP-712 attestation (issued after the recipient proves the phone by OTP and
///   presents the link secret) bound to the claim, the recipient account and a deadline.
/// - Receive-first cap: claims above `starterCap` require the recipient to have an EXIT key registered.
///   Claims are never split.
/// - Claim, cancel and refund are mutually exclusive; each claim pays out at most once.
/// Testnet / synthetic data only. Not audited.
contract ClaimEscrow is EIP712 {
    using SafeTransferLib for address;

    enum Status {
        NONE,
        OPEN,
        CLAIMED,
        CANCELLED,
        REFUNDED
    }

    struct Claim {
        address sender;
        uint64 expiry;
        Status status;
        address recipient;
        uint256 amount;
        bytes32 idHash;
    }

    bytes32 public constant CLAIM_TYPEHASH =
        keccak256("ClaimRelease(bytes32 claimId,address recipient,uint256 deadline)");

    address public immutable token;
    address public immutable verifier;
    uint256 public immutable starterCap;
    uint64 public immutable claimTtl;

    address public factory;
    address private _deployer;
    uint256 public totalOpen;
    mapping(bytes32 => Claim) private _claims;

    event Deposited(bytes32 indexed claimId, address indexed sender, uint256 amount, bytes32 idHash, uint64 expiry);
    event Claimed(bytes32 indexed claimId, address indexed recipient, uint256 amount);
    event Cancelled(bytes32 indexed claimId, address indexed sender, uint256 amount);
    event Refunded(bytes32 indexed claimId, address indexed sender, uint256 amount);
    event FactorySet(address factory);

    error FactoryAlreadySet();
    error NotDeployer();
    error InvalidAmount();
    error ClaimExists();
    error NotOpen();
    error ClaimExpired();
    error NotExpired();
    error DeadlinePassed();
    error NotExitAccount();
    error BadAttestation();
    error BackupRequired(uint256 amount, uint256 starterCap);
    error NotSender();

    constructor(address token_, address verifier_, uint256 starterCap_, uint64 claimTtl_) {
        token = token_;
        verifier = verifier_;
        starterCap = starterCap_;
        claimTtl = claimTtl_;
        _deployer = msg.sender;
    }

    /// @notice One-time wiring to the account factory (resolves the deployment-order cycle).
    function setFactory(address factory_) external {
        if (msg.sender != _deployer) revert NotDeployer();
        if (factory != address(0)) revert FactoryAlreadySet();
        factory = factory_;
        _deployer = address(0);
        emit FactorySet(factory_);
    }

    function deposit(bytes32 claimId, uint256 amount, bytes32 idHash) external {
        if (amount == 0) revert InvalidAmount();
        if (_claims[claimId].status != Status.NONE) revert ClaimExists();
        uint64 expiry = uint64(block.timestamp) + claimTtl;
        _claims[claimId] = Claim(msg.sender, expiry, Status.OPEN, address(0), amount, idHash);
        totalOpen += amount;
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(claimId, msg.sender, amount, idHash, expiry);
    }

    /// @notice Called by the recipient EXIT account itself (msg.sender is the recipient).
    function claim(bytes32 claimId, uint256 deadline, bytes calldata attestation) external {
        Claim storage c = _claims[claimId];
        if (c.status != Status.OPEN) revert NotOpen();
        if (block.timestamp > c.expiry) revert ClaimExpired();
        if (block.timestamp > deadline) revert DeadlinePassed();
        if (!IExitFactory(factory).isAccount(msg.sender)) revert NotExitAccount();
        bytes32 digest = _hashTypedData(keccak256(abi.encode(CLAIM_TYPEHASH, claimId, msg.sender, deadline)));
        if (ECDSA.recover(digest, attestation) != verifier) revert BadAttestation();
        uint256 amount = c.amount;
        if (amount > starterCap && !IExitAccountView(msg.sender).hasExitKey()) {
            revert BackupRequired(amount, starterCap);
        }
        c.status = Status.CLAIMED;
        c.recipient = msg.sender;
        totalOpen -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Claimed(claimId, msg.sender, amount);
    }

    /// @notice Sender may take back an unclaimed payment at any time.
    function cancel(bytes32 claimId) external {
        Claim storage c = _claims[claimId];
        if (c.status != Status.OPEN) revert NotOpen();
        if (msg.sender != c.sender) revert NotSender();
        c.status = Status.CANCELLED;
        totalOpen -= c.amount;
        token.safeTransfer(c.sender, c.amount);
        emit Cancelled(claimId, c.sender, c.amount);
    }

    /// @notice Anyone may return an expired, unclaimed payment to its sender.
    function refund(bytes32 claimId) external {
        Claim storage c = _claims[claimId];
        if (c.status != Status.OPEN) revert NotOpen();
        if (block.timestamp <= c.expiry) revert NotExpired();
        c.status = Status.REFUNDED;
        totalOpen -= c.amount;
        token.safeTransfer(c.sender, c.amount);
        emit Refunded(claimId, c.sender, c.amount);
    }

    function getClaim(bytes32 claimId) external view returns (Claim memory) {
        return _claims[claimId];
    }

    function claimDigest(bytes32 claimId, address recipient, uint256 deadline) external view returns (bytes32) {
        return _hashTypedData(keccak256(abi.encode(CLAIM_TYPEHASH, claimId, recipient, deadline)));
    }

    function _domainNameAndVersion() internal pure override returns (string memory, string memory) {
        return ("ClaimEscrow", "1");
    }
}

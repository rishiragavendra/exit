// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {Test, Vm} from "forge-std/Test.sol";
import {EntryPoint} from "account-abstraction/core/EntryPoint.sol";
import {UserOperation} from "account-abstraction/interfaces/UserOperation.sol";
import {WebAuthn} from "webauthn-sol/WebAuthn.sol";
import {Base64} from "solady/utils/Base64.sol";

import {ExitAccount} from "../src/ExitAccount.sol";
import {ExitAccountFactory} from "../src/ExitAccountFactory.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

interface IVmP256 {
    function publicKeyP256(uint256 privateKey) external pure returns (uint256 x, uint256 y);
}

/// Shared fixture: real EntryPoint v0.6, real WebAuthn (P-256) signatures produced with Foundry cheatcodes.
abstract contract ExitTestBase is Test {
    uint256 internal constant P256_N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551;
    IVmP256 internal constant VM_P256 = IVmP256(address(uint160(uint256(keccak256("hevm cheat code")))));

    EntryPoint internal ep;
    MockUSDC internal usdc;
    ClaimEscrow internal escrow;
    ExitAccount internal impl;
    ExitAccountFactory internal factory;

    uint256 internal verifierPk = 0xBEEF;
    address internal verifier;
    address payable internal beneficiary = payable(address(0xB0B));

    uint256 internal appPk = 0xA11CE;
    uint256 internal exitPk = 0xE817;
    uint256 internal newAppPk = 0x2EC0;
    uint256 internal appX;
    uint256 internal appY;
    uint256 internal exitX;
    uint256 internal exitY;

    ExitAccount internal account;

    uint256 internal constant STARTER = 25e6;
    uint256 internal constant PROVEN = 250e6;
    uint64 internal constant PROOF_TTL = 90 days;
    uint64 internal constant EXIT_ADD_DELAY = 1 days;
    uint64 internal constant RECOVERY_DELAY = 2 days;
    uint64 internal constant CLAIM_TTL = 7 days;

    bytes32 internal constant USER_OP_EVENT =
        keccak256("UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256)");

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        verifier = vm.addr(verifierPk);
        ep = new EntryPoint();
        usdc = new MockUSDC();
        escrow = new ClaimEscrow(address(usdc), verifier, STARTER, CLAIM_TTL);
        impl = new ExitAccount(
            address(ep),
            address(usdc),
            address(escrow),
            verifier,
            ExitAccount.Params({
                starterLimit: STARTER,
                provenLimit: PROVEN,
                instantExitCap: STARTER,
                proofTtl: PROOF_TTL,
                exitAddDelay: EXIT_ADD_DELAY,
                recoveryDelay: RECOVERY_DELAY
            })
        );
        factory = new ExitAccountFactory(address(impl));
        escrow.setFactory(address(factory));

        (appX, appY) = VM_P256.publicKeyP256(appPk);
        (exitX, exitY) = VM_P256.publicKeyP256(exitPk);
        account = ExitAccount(payable(factory.createAccount(appX, appY, 0)));
    }

    // ------------------------------------------------------------------ signing
    function _webauthn(uint256 pk, bytes32 challenge, uint8 flags) internal pure returns (WebAuthn.WebAuthnAuth memory) {
        string memory c = Base64.encode(abi.encode(challenge), true, true);
        string memory clientDataJSON =
            string.concat('{"type":"webauthn.get","challenge":"', c, '","origin":"https://app.exit.test","crossOrigin":false}');
        bytes memory authData = abi.encodePacked(sha256("app.exit.test"), flags, uint32(1));
        bytes32 h = sha256(abi.encodePacked(authData, sha256(bytes(clientDataJSON))));
        (bytes32 r, bytes32 s) = vm.signP256(pk, h);
        uint256 sv = uint256(s);
        if (sv > P256_N / 2) sv = P256_N - sv;
        return WebAuthn.WebAuthnAuth(authData, clientDataJSON, 23, 1, uint256(r), sv);
    }

    function _op(address sender, bytes memory callData, uint256 keyIndex, uint256 pk, uint8 flags)
        internal
        view
        returns (UserOperation memory op)
    {
        op = UserOperation({
            sender: sender,
            nonce: ep.getNonce(sender, 0),
            initCode: "",
            callData: callData,
            callGasLimit: 2_000_000,
            verificationGasLimit: 3_000_000,
            preVerificationGas: 60_000,
            maxFeePerGas: 0,
            maxPriorityFeePerGas: 0,
            paymasterAndData: "",
            signature: ""
        });
        bytes32 h = ep.getUserOpHash(op);
        op.signature = abi.encode(keyIndex, abi.encode(_webauthn(pk, h, flags)));
    }

    /// Submits one op directly through EntryPoint.handleOps (self-relay). Returns execution success.
    function _submit(UserOperation memory op) internal returns (bool success) {
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.recordLogs();
        ep.handleOps(ops, beneficiary);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == USER_OP_EVENT) {
                (, success,,) = abi.decode(logs[i].data, (uint256, bool, uint256, uint256));
                return success;
            }
        }
        revert("no UserOperationEvent");
    }

    function _app(bytes memory callData) internal returns (bool) {
        return _submit(_op(address(account), callData, 0, appPk, 0x05));
    }

    function _exitOp(bytes memory callData) internal returns (bool) {
        return _submit(_op(address(account), callData, account.exitKeyIndex(), exitPk, 0x05));
    }

    // ------------------------------------------------------------- call builders
    function _appCalls(address target, bytes memory data) internal pure returns (bytes memory) {
        ExitAccount.Call[] memory calls = new ExitAccount.Call[](1);
        calls[0] = ExitAccount.Call(target, 0, data);
        return abi.encodeCall(ExitAccount.executeApp, (calls));
    }

    function _transferCall(address to, uint256 amount) internal view returns (bytes memory) {
        return _appCalls(address(usdc), abi.encodeWithSelector(usdc.transfer.selector, to, amount));
    }

    function _addExit() internal {
        assertTrue(_app(abi.encodeCall(ExitAccount.addExitKey, (exitX, exitY))), "add exit");
    }

    function _prove() internal {
        assertTrue(_exitOp(abi.encodeCall(ExitAccount.proveExit, ())), "prove");
    }

    function _signDigest(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _recoveryAttestation(uint256 x, uint256 y, uint256 deadline) internal view returns (bytes memory) {
        return _signDigest(verifierPk, account.recoveryDigest(x, y, account.recoveryNonce(), deadline));
    }

    function _claimAttestation(bytes32 claimId, address recipient, uint256 deadline)
        internal
        view
        returns (bytes memory)
    {
        return _signDigest(verifierPk, escrow.claimDigest(claimId, recipient, deadline));
    }
}

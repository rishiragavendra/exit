// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {ExitTestBase} from "./ExitTestBase.sol";
import {ExitAccount} from "../src/ExitAccount.sol";
import {UserOperation} from "account-abstraction/interfaces/UserOperation.sol";

contract ExitAccountTest is ExitTestBase {
    address internal bob = address(0xB0B0);

    function test_FactoryIsDeterministicAndRegistered() public {
        assertEq(factory.getAddress(appX, appY, 0), address(account));
        assertTrue(factory.isAccount(address(account)));
        // idempotent
        assertEq(factory.createAccount(appX, appY, 0), address(account));
        vm.expectRevert(ExitAccount.AlreadyInitialized.selector);
        account.initialize(1, 2);
        vm.expectRevert(ExitAccount.AlreadyInitialized.selector);
        impl.initialize(1, 2);
    }

    function test_AppTransferWithinStarterLimit() public {
        usdc.mint(address(account), 100e6);
        assertEq(account.dailyLimit(), STARTER);
        assertTrue(_app(_transferCall(bob, 20e6)));
        assertEq(usdc.balanceOf(bob), 20e6);
        // 10 more would exceed 25 -> execution fails, no funds move
        assertFalse(_app(_transferCall(bob, 10e6)));
        assertEq(usdc.balanceOf(bob), 20e6);
        assertEq(account.spentToday(), 20e6);
        // next day the window resets
        vm.warp(block.timestamp + 1 days);
        assertTrue(_app(_transferCall(bob, 25e6)));
    }

    function test_AppCannotUseUnrestrictedEntryPoints() public {
        usdc.mint(address(account), 10e6);
        UserOperation memory op = _op(
            address(account),
            abi.encodeCall(ExitAccount.execute, (address(usdc), 0, abi.encodeWithSelector(usdc.transfer.selector, bob, 1e6))),
            0,
            appPk,
            0x05
        );
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert();
        ep.handleOps(ops, beneficiary);
    }

    function test_AppCannotProveExit() public {
        _addExit();
        UserOperation memory op = _op(address(account), abi.encodeCall(ExitAccount.proveExit, ()), 0, appPk, 0x05);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert();
        ep.handleOps(ops, beneficiary);
        assertFalse(account.proofFresh());
    }

    function test_AppCannotApproveArbitrarySpenderOrCallOtherTargets() public {
        usdc.mint(address(account), 10e6);
        assertFalse(_app(_appCalls(address(usdc), abi.encodeWithSelector(usdc.approve.selector, bob, 1e6))));
        assertFalse(_app(_appCalls(bob, "")));
        assertFalse(_app(_appCalls(address(account), abi.encodeCall(ExitAccount.proveExit, ()))));
        assertEq(usdc.allowance(address(account), bob), 0);
    }

    function test_UserVerificationRequired() public {
        UserOperation memory op = _op(address(account), _transferCall(bob, 1e6), 0, appPk, 0x01); // UP only
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert();
        ep.handleOps(ops, beneficiary);
    }

    function test_WrongKeyRejected() public {
        UserOperation memory op = _op(address(account), _transferCall(bob, 1e6), 0, exitPk, 0x05);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert();
        ep.handleOps(ops, beneficiary);
    }

    function test_ExitKeyInstantThenDrillUnlocksProvenLimit() public {
        usdc.mint(address(account), 20e6); // receive-first starter balance
        _addExit();
        assertTrue(account.hasExitKey());
        assertFalse(account.proofFresh());
        assertEq(account.dailyLimit(), STARTER);

        _prove();
        assertTrue(account.proofFresh());
        assertEq(account.lastProofAt(), block.timestamp);
        assertEq(account.dailyLimit(), PROVEN);
        assertEq(usdc.balanceOf(address(account)), 20e6, "drill moves no funds");

        usdc.mint(address(account), 300e6);
        assertTrue(_app(_transferCall(bob, 200e6)));
        assertFalse(_app(_transferCall(bob, 60e6)));
    }

    function test_ProofExpiresAfterTtl() public {
        _addExit();
        _prove();
        vm.warp(block.timestamp + PROOF_TTL);
        assertTrue(account.proofFresh());
        vm.warp(block.timestamp + 1);
        assertFalse(account.proofFresh());
        assertEq(account.dailyLimit(), STARTER);
    }

    function test_ExitKeyTimelockedAboveInstantCap() public {
        usdc.mint(address(account), 100e6);
        _addExit();
        assertFalse(account.hasExitKey());
        (,, uint64 after_) = account.pendingExit();
        assertEq(after_, block.timestamp + EXIT_ADD_DELAY);
        vm.expectRevert(abi.encodeWithSelector(ExitAccount.TooEarly.selector, after_));
        account.finalizeExitKey();
        vm.warp(after_);
        account.finalizeExitKey();
        assertTrue(account.hasExitKey());
    }

    function test_AppCanCancelPendingExitKey() public {
        usdc.mint(address(account), 100e6);
        _addExit();
        assertTrue(_app(abi.encodeCall(ExitAccount.cancelPendingExitKey, ())));
        vm.warp(block.timestamp + EXIT_ADD_DELAY);
        vm.expectRevert(ExitAccount.NoPendingExitKey.selector);
        account.finalizeExitKey();
    }

    function test_SecondExitKeyRejected() public {
        _addExit();
        assertFalse(_app(abi.encodeCall(ExitAccount.addExitKey, (exitX + 1, exitY))));
    }

    function test_ExitKeyWithdrawsWithoutLimit() public {
        usdc.mint(address(account), 1_000e6);
        _addExit(); // timelocked because balance > cap
        vm.warp(block.timestamp + EXIT_ADD_DELAY);
        account.finalizeExitKey();
        assertTrue(
            _exitOp(abi.encodeCall(ExitAccount.execute, (address(usdc), 0, abi.encodeWithSelector(usdc.transfer.selector, bob, 1_000e6))))
        );
        assertEq(usdc.balanceOf(bob), 1_000e6);
    }

    function test_RecoveryPausesAppKeepsExitThenCancel() public {
        usdc.mint(address(account), 20e6);
        _addExit();
        _prove();
        (uint256 nx, uint256 ny) = VM_P256.publicKeyP256(newAppPk);
        uint256 deadline = block.timestamp + 1 hours;
        account.startRecovery(nx, ny, deadline, _recoveryAttestation(nx, ny, deadline));
        assertEq(account.dailyLimit(), 0);
        assertFalse(_app(_transferCall(bob, 1e6)), "APP paused");
        assertTrue(
            _exitOp(abi.encodeCall(ExitAccount.execute, (address(usdc), 0, abi.encodeWithSelector(usdc.transfer.selector, bob, 5e6)))),
            "EXIT still works"
        );
        assertTrue(_exitOp(abi.encodeCall(ExitAccount.cancelRecovery, ())));
        (,, uint64 after_) = account.pendingRecovery();
        assertEq(after_, 0);
        assertTrue(_app(_transferCall(bob, 1e6)));
    }

    function test_RecoveryAttestationCannotBeReplayedOrForged() public {
        (uint256 nx, uint256 ny) = VM_P256.publicKeyP256(newAppPk);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory att = _recoveryAttestation(nx, ny, deadline);
        // forged by a non-verifier key
        bytes memory forged = _signDigest(0xBAD, account.recoveryDigest(nx, ny, 0, deadline));
        vm.expectRevert(ExitAccount.BadAttestation.selector);
        account.startRecovery(nx, ny, deadline, forged);
        // different key than attested
        vm.expectRevert(ExitAccount.BadAttestation.selector);
        account.startRecovery(nx + 1, ny, deadline, att);
        account.startRecovery(nx, ny, deadline, att);
        assertTrue(_app(abi.encodeCall(ExitAccount.cancelRecovery, ())));
        // nonce advanced: the old attestation is dead
        vm.expectRevert(ExitAccount.BadAttestation.selector);
        account.startRecovery(nx, ny, deadline, att);
        // expired deadline
        vm.warp(deadline + 1);
        vm.expectRevert(ExitAccount.Expired.selector);
        account.startRecovery(nx, ny, deadline, att);
    }

    function test_RecoveryFinalizeQuarantinesOldAppAndResetsProof() public {
        usdc.mint(address(account), 20e6);
        _addExit();
        _prove();
        (uint256 nx, uint256 ny) = VM_P256.publicKeyP256(newAppPk);
        uint256 deadline = block.timestamp + 1 hours;
        account.startRecovery(nx, ny, deadline, _recoveryAttestation(nx, ny, deadline));
        vm.expectRevert();
        account.finalizeRecovery();
        vm.warp(block.timestamp + RECOVERY_DELAY);
        account.finalizeRecovery();

        ExitAccount.Key memory old = account.getKey(0);
        assertFalse(old.active);
        assertTrue(old.quarantined);
        assertFalse(account.proofFresh());
        assertEq(account.dailyLimit(), STARTER);

        // old APP key is now rejected at validation
        UserOperation memory op = _op(address(account), _transferCall(bob, 1e6), 0, appPk, 0x05);
        UserOperation[] memory ops = new UserOperation[](1);
        ops[0] = op;
        vm.expectRevert();
        ep.handleOps(ops, beneficiary);

        // new APP key (index 2: app=0, exit=1, new=2) works under the starter limit
        assertTrue(_submit(_op(address(account), _transferCall(bob, 5e6), 2, newAppPk, 0x05)));
        assertEq(usdc.balanceOf(bob), 5e6);
    }

    function test_KeyChangeResetsProof() public {
        _addExit();
        _prove();
        (uint256 nx, uint256 ny) = VM_P256.publicKeyP256(newAppPk);
        assertTrue(_exitOp(abi.encodeCall(ExitAccount.addAppKey, (nx, ny))));
        assertFalse(account.proofFresh());
        assertEq(account.dailyLimit(), STARTER);
    }

    function test_StatusView() public {
        usdc.mint(address(account), 7e6);
        ExitAccount.Status memory s = account.status();
        assertEq(s.appKeys, 1);
        assertFalse(s.hasExitKey);
        assertEq(s.dailyLimit, STARTER);
        assertEq(s.balance, 7e6);
        _addExit();
        _prove();
        s = account.status();
        assertTrue(s.hasExitKey);
        assertTrue(s.proofFresh);
        assertEq(s.proofExpiresAt, block.timestamp + PROOF_TTL);
        assertEq(s.dailyLimit, PROVEN);
    }

    function testFuzz_AppNeverExceedsDailyLimit(uint256 a, uint256 b) public {
        a = bound(a, 1, 40e6);
        b = bound(b, 1, 40e6);
        usdc.mint(address(account), 100e6);
        _app(_transferCall(bob, a));
        _app(_transferCall(bob, b));
        assertLe(usdc.balanceOf(bob), STARTER);
        assertLe(account.spentToday(), STARTER);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {ExitTestBase} from "./ExitTestBase.sol";
import {ExitAccount} from "../src/ExitAccount.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";

contract ClaimEscrowTest is ExitTestBase {
    address internal asha = address(0xA5A);
    bytes32 internal idHash = keccak256(abi.encodePacked("+919000000001", bytes32(uint256(42))));

    function _deposit(bytes32 claimId, uint256 amount) internal {
        usdc.mint(asha, amount);
        vm.startPrank(asha);
        usdc.approve(address(escrow), amount);
        escrow.deposit(claimId, amount, idHash);
        vm.stopPrank();
    }

    function _claimCall(bytes32 claimId, uint256 deadline) internal view returns (bytes memory) {
        bytes memory att = _claimAttestation(claimId, address(account), deadline);
        return _appCalls(address(escrow), abi.encodeCall(ClaimEscrow.claim, (claimId, deadline, att)));
    }

    function test_SmallClaimBeforeBackup() public {
        _deposit("c1", 20e6);
        assertTrue(_app(_claimCall("c1", block.timestamp + 1 hours)));
        assertEq(usdc.balanceOf(address(account)), 20e6);
        ClaimEscrow.Claim memory c = escrow.getClaim("c1");
        assertEq(uint8(c.status), uint8(ClaimEscrow.Status.CLAIMED));
        assertEq(c.recipient, address(account));
        assertEq(escrow.totalOpen(), 0);
    }

    function test_LargeClaimWaitsForBackup() public {
        _deposit("big", 100e6);
        assertFalse(_app(_claimCall("big", block.timestamp + 1 hours)), "blocked without exit key");
        assertEq(usdc.balanceOf(address(account)), 0);
        _addExit(); // balance 0 <= cap -> instant
        assertTrue(_app(_claimCall("big", block.timestamp + 1 hours)));
        assertEq(usdc.balanceOf(address(account)), 100e6, "not split");
    }

    function test_AttestationBoundToRecipientAndClaim() public {
        _deposit("c1", 5e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory attForOther = _claimAttestation("c1", address(0xCAFE), deadline);
        assertFalse(_app(_appCalls(address(escrow), abi.encodeCall(ClaimEscrow.claim, ("c1", deadline, attForOther)))));
        bytes memory attOtherClaim = _claimAttestation("c2", address(account), deadline);
        assertFalse(_app(_appCalls(address(escrow), abi.encodeCall(ClaimEscrow.claim, ("c1", deadline, attOtherClaim)))));
        assertEq(usdc.balanceOf(address(account)), 0);
    }

    function test_OnlyExitAccountsCanClaim() public {
        _deposit("c1", 5e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory att = _signDigest(verifierPk, escrow.claimDigest("c1", address(this), deadline));
        vm.expectRevert(ClaimEscrow.NotExitAccount.selector);
        escrow.claim("c1", deadline, att);
    }

    function test_ClaimOnceAndMutuallyExclusive() public {
        _deposit("c1", 5e6);
        assertTrue(_app(_claimCall("c1", block.timestamp + 1 hours)));
        assertFalse(_app(_claimCall("c1", block.timestamp + 1 hours)), "double claim");
        vm.prank(asha);
        vm.expectRevert(ClaimEscrow.NotOpen.selector);
        escrow.cancel("c1");
        vm.warp(block.timestamp + CLAIM_TTL + 1);
        vm.expectRevert(ClaimEscrow.NotOpen.selector);
        escrow.refund("c1");
    }

    function test_CancelBySenderOnly() public {
        _deposit("c1", 5e6);
        vm.expectRevert(ClaimEscrow.NotSender.selector);
        escrow.cancel("c1");
        vm.prank(asha);
        escrow.cancel("c1");
        assertEq(usdc.balanceOf(asha), 5e6);
        assertFalse(_app(_claimCall("c1", block.timestamp + 1 hours)));
    }

    function test_RefundAfterExpiryOnly() public {
        _deposit("c1", 5e6);
        vm.expectRevert(ClaimEscrow.NotExpired.selector);
        escrow.refund("c1");
        vm.warp(block.timestamp + CLAIM_TTL + 1);
        assertFalse(_app(_claimCall("c1", block.timestamp + 1 hours)), "expired claim");
        escrow.refund("c1"); // anyone may trigger; funds go to the sender
        assertEq(usdc.balanceOf(asha), 5e6);
    }

    function test_DuplicateClaimIdRejected() public {
        _deposit("c1", 5e6);
        usdc.mint(asha, 5e6);
        vm.startPrank(asha);
        usdc.approve(address(escrow), 5e6);
        vm.expectRevert(ClaimEscrow.ClaimExists.selector);
        escrow.deposit("c1", 5e6, idHash);
        vm.stopPrank();
    }

    function test_AppDepositCountsAgainstLimit() public {
        usdc.mint(address(account), 100e6);
        ExitAccount.Call[] memory calls = new ExitAccount.Call[](2);
        calls[0] = ExitAccount.Call(address(usdc), 0, abi.encodeWithSelector(usdc.approve.selector, address(escrow), 20e6));
        calls[1] = ExitAccount.Call(address(escrow), 0, abi.encodeCall(ClaimEscrow.deposit, ("p1", 20e6, idHash)));
        assertTrue(_app(abi.encodeCall(ExitAccount.executeApp, (calls))));
        assertEq(escrow.getClaim("p1").amount, 20e6);
        assertEq(account.spentToday(), 20e6);
        calls[0] = ExitAccount.Call(address(usdc), 0, abi.encodeWithSelector(usdc.approve.selector, address(escrow), 10e6));
        calls[1] = ExitAccount.Call(address(escrow), 0, abi.encodeCall(ClaimEscrow.deposit, ("p2", 10e6, idHash)));
        assertFalse(_app(abi.encodeCall(ExitAccount.executeApp, (calls))), "over limit");
        // sender account can cancel its own deposit through the escrow
        assertTrue(_app(_appCalls(address(escrow), abi.encodeCall(ClaimEscrow.cancel, ("p1")))));
        assertEq(usdc.balanceOf(address(account)), 100e6);
    }

    function test_FactoryWiringIsOneShot() public {
        vm.expectRevert(ClaimEscrow.NotDeployer.selector);
        escrow.setFactory(address(1));
    }

    function testFuzz_ClaimRespectsCap(uint256 amount) public {
        amount = bound(amount, 1, 1_000e6);
        _deposit("f", amount);
        bool ok = _app(_claimCall("f", block.timestamp + 1 hours));
        assertEq(ok, amount <= STARTER);
        assertEq(usdc.balanceOf(address(account)), ok ? amount : 0);
    }
}

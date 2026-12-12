// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {Test} from "forge-std/Test.sol";
import {ClaimEscrow} from "../src/ClaimEscrow.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

contract EscrowHandler is Test {
    ClaimEscrow public escrow;
    MockUSDC public usdc;
    bytes32[] public ids;
    uint256 public paidOut;
    uint256 public deposited;
    mapping(bytes32 => uint256) public payouts;

    constructor(ClaimEscrow e, MockUSDC u) {
        escrow = e;
        usdc = u;
    }

    function deposit(uint256 amount, uint256 salt) external {
        amount = bound(amount, 1, 5_000e6);
        bytes32 id = keccak256(abi.encode(salt, ids.length));
        usdc.mint(address(this), amount);
        usdc.approve(address(escrow), amount);
        escrow.deposit(id, amount, bytes32(salt));
        ids.push(id);
        deposited += amount;
    }

    function cancel(uint256 i) external {
        if (ids.length == 0) return;
        bytes32 id = ids[i % ids.length];
        ClaimEscrow.Claim memory c = escrow.getClaim(id);
        try escrow.cancel(id) {
            paidOut += c.amount;
            payouts[id] += 1;
        } catch {}
    }

    function refund(uint256 i, uint256 dt) external {
        if (ids.length == 0) return;
        vm.warp(block.timestamp + bound(dt, 0, 10 days));
        bytes32 id = ids[i % ids.length];
        ClaimEscrow.Claim memory c = escrow.getClaim(id);
        try escrow.refund(id) {
            paidOut += c.amount;
            payouts[id] += 1;
        } catch {}
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }
}

/// Escrow accounting: balance always equals the sum of open claims; no claim ever pays twice.
contract EscrowInvariants is Test {
    ClaimEscrow internal escrow;
    MockUSDC internal usdc;
    EscrowHandler internal handler;

    function setUp() public {
        usdc = new MockUSDC();
        escrow = new ClaimEscrow(address(usdc), address(0xBEEF), 25e6, 7 days);
        escrow.setFactory(address(0xFAC));
        handler = new EscrowHandler(escrow, usdc);
        targetContract(address(handler));
    }

    function invariant_BalanceEqualsOpenClaims() public {
        assertEq(usdc.balanceOf(address(escrow)), escrow.totalOpen());
    }

    function invariant_ConservesValue() public {
        assertEq(handler.deposited(), handler.paidOut() + escrow.totalOpen());
    }

    function invariant_EachClaimPaysAtMostOnce() public {
        uint256 n = handler.idCount();
        for (uint256 i; i < n; ++i) {
            assertLe(handler.payouts(handler.ids(i)), 1);
        }
    }
}

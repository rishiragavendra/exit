// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {ERC20} from "solady/tokens/ERC20.sol";

/// @title MockUSDC
/// @notice TEST-ONLY 6-decimal token for the EXIT testnet / local demo. Has no value.
///         Anyone may mint up to MAX_MINT per call so demos are reproducible.
contract MockUSDC is ERC20 {
    uint256 public constant MAX_MINT = 10_000e6;

    error MintTooLarge();

    function name() public pure override returns (string memory) {
        return "Mock USD Coin (test)";
    }

    function symbol() public pure override returns (string memory) {
        return "tUSDC";
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        if (amount > MAX_MINT) revert MintTooLarge();
        _mint(to, amount);
    }
}

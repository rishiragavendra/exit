// SPDX-License-Identifier: MIT
pragma solidity 0.8.23;

import {LibClone} from "solady/utils/LibClone.sol";
import {ExitAccount} from "./ExitAccount.sol";

/// @title ExitAccountFactory
/// @notice Deterministic, non-upgradeable EIP-1167 clones of one ExitAccount implementation.
///         The account address depends only on the first APP key and a salt, so it can be shown
///         before deployment. There is no admin, upgrade or pause path.
contract ExitAccountFactory {
    address public immutable implementation;
    address public immutable escrow;
    address public immutable token;
    address public immutable entryPoint;

    mapping(address => bool) public isAccount;

    event AccountCreated(address indexed account, uint256 x, uint256 y, uint256 salt);

    constructor(address implementation_) {
        implementation = implementation_;
        ExitAccount impl = ExitAccount(payable(implementation_));
        escrow = impl.escrow();
        token = impl.token();
        entryPoint = impl.entryPoint();
    }

    function createAccount(uint256 x, uint256 y, uint256 salt) external returns (address account) {
        bytes32 s = _salt(x, y, salt);
        account = LibClone.predictDeterministicAddress(implementation, s, address(this));
        if (account.code.length > 0) return account;
        account = LibClone.cloneDeterministic(implementation, s);
        ExitAccount(payable(account)).initialize(x, y);
        isAccount[account] = true;
        emit AccountCreated(account, x, y, salt);
    }

    function getAddress(uint256 x, uint256 y, uint256 salt) external view returns (address) {
        return LibClone.predictDeterministicAddress(implementation, _salt(x, y, salt), address(this));
    }

    function _salt(uint256 x, uint256 y, uint256 salt) internal pure returns (bytes32) {
        return keccak256(abi.encode(x, y, salt));
    }
}

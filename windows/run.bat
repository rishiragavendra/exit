@echo off
setlocal
cd /d "%~dp0.."
title EXIT. local stack
where node >nul 2>nul
if errorlevel 1 (
  echo [exit] Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node scripts\dev.mjs
if errorlevel 1 pause

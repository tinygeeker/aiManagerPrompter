@echo off
chcp 65001 >nul
title AI Manager Prompter
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [Error] Node.js not found. Please install Node.js first: https://nodejs.org/
    pause
    exit /b 1
)

node "%~dp0scripts\start.js" %*
if %errorlevel% neq 0 (
    echo.
    echo [Error] Launch failed with exit code %errorlevel%.
    pause
    exit /b %errorlevel%
)

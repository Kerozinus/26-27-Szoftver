@echo off
cd /d %~dp0
set RS_DB_DRIVER=sqlite
if not exist data\robotszimulator.sqlite C:\php\php.exe setup\install.php
start http://localhost:8080
C:\php\php.exe -S localhost:8080 -t public

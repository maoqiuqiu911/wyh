#!/bin/bash
# 用法: tools/s.sh 名称 "js" [query] ；环境变量 W/H
cd /home/user/wyh; PW_ROOT=$(npm root -g)/x.js W=${W:-960} H=${H:-540} timeout ${T:-280} node tools/shot.mjs .shots/$1.jpg "$2" "$3"

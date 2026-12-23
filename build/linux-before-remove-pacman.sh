#!/bin/bash

if [ -d /run/systemd/system ]; then
    systemctl disable --now may-route-daemon.service || true
fi

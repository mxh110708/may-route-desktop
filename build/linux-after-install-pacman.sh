#!/bin/bash

ln -sf "/opt/May Route/may-route" /usr/bin/may-route

if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    chmod 4755 "/opt/May Route/chrome-sandbox" || true
else
    chmod 0755 "/opt/May Route/chrome-sandbox" || true
fi

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi

if [ -d /run/systemd/system ]; then
    systemctl daemon-reload
    if systemctl cat polkit-agent-helper.socket >/dev/null 2>&1; then
        systemctl start polkit-agent-helper.socket
    fi
    systemctl enable may-route-daemon.service
    systemctl restart may-route-daemon.service
else
    echo "systemd is not running, skipping the May Route service startup"
fi

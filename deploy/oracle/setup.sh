#!/usr/bin/env bash
# One-shot setup of the Apex sync API on a fresh Oracle Ubuntu instance.
# Expects the repo's sync_api/ plus this folder's files copied to /tmp/apex-deploy.
# Safe to re-run: keeps an existing .env and database.
# First run: bash setup.sh apex.example.com   (a name that points at this server)
set -euo pipefail
DOMAIN="${1:-}"
SRC=/tmp/apex-deploy
DEST=/opt/apex

# 1 GB RAM: a swap file keeps image builds from running out of memory.
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

if ! command -v docker >/dev/null; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io docker-compose-v2
  sudo systemctl enable --now docker
fi

# Oracle's Ubuntu images reject everything but SSH in iptables; open 80/443
# ahead of that REJECT rule and persist it.
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    at=$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" {print $1; exit}')
    sudo iptables -I INPUT "${at:-1}" -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  fi
done
if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save >/dev/null; fi

sudo mkdir -p "$DEST"
sudo chown "$USER:$USER" "$DEST"
mkdir -p "$DEST/sync_api" "$DEST/apex-data" "$DEST/caddy-data"
cp "$SRC"/sync_api/{apex_sync_api.py,Dockerfile,requirements.txt} "$DEST/sync_api/"
rm -f "$DEST/sync_api/web_app.html"
cp "$SRC"/docker-compose.yml "$SRC"/Caddyfile "$DEST/"

if ! grep -qs '^APEX_DOMAIN=' "$DEST/.env" && [ -z "$DOMAIN" ]; then
  echo "Give the server's domain: bash setup.sh apex.example.com" >&2
  exit 1
fi
if [ ! -f "$DEST/.env" ]; then
  cat > "$DEST/.env" <<EOF
APEX_SYNC_ADMIN_TOKEN=$(openssl rand -hex 24)
APEX_SYNC_PUBLIC_BASE=https://${DOMAIN%%,*}
APEX_SYNC_TZ=${APEX_SYNC_TZ:-Asia/Kolkata}
EOF
  chmod 600 "$DEST/.env"
  echo "Created $DEST/.env with a new admin token."
fi

if [ -n "$DOMAIN" ]; then
  sed -i '/^APEX_DOMAIN=/d' "$DEST/.env"
  echo "APEX_DOMAIN=\"$DOMAIN\"" >> "$DEST/.env"
fi

cd "$DEST"
sudo docker compose up -d --build
sleep 8
sudo docker compose ps

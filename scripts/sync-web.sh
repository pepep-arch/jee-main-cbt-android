#!/usr/bin/env bash
set -euo pipefail

WEB_REPO_URL="${WEB_REPO_URL:-https://github.com/pepep-arch/jee-main-cbt-pwa.git}"
WEB_BRANCH="${WEB_BRANCH:-main}"
WEB_SRC_DIR="web-src"

if [ -d "$WEB_SRC_DIR/.git" ]; then
  echo "Updating existing $WEB_SRC_DIR ($WEB_BRANCH)..."
  git -C "$WEB_SRC_DIR" fetch origin "$WEB_BRANCH" --depth 1
  git -C "$WEB_SRC_DIR" checkout "$WEB_BRANCH"
  git -C "$WEB_SRC_DIR" reset --hard "origin/$WEB_BRANCH"
else
  echo "Cloning $WEB_REPO_URL ($WEB_BRANCH) into $WEB_SRC_DIR..."
  git clone --depth 1 --branch "$WEB_BRANCH" "$WEB_REPO_URL" "$WEB_SRC_DIR"
fi

echo "Installing web dependencies..."
(cd "$WEB_SRC_DIR" && npm install --no-audit --no-fund --legacy-peer-deps)

echo "Building web app..."
(cd "$WEB_SRC_DIR" && npm run build)

echo "Copying built bundle to www/..."
rm -rf www/*
cp -r "$WEB_SRC_DIR/dist/." www/

echo "Done! Web assets synced to www/."

#!/bin/sh
set -e
: "${BACKEND_URL:=http://backend:3001}"
if [ -z "$RTMP_HOOK_TOKEN" ]; then
  echo "RTMP_HOOK_TOKEN is required (must match the backend's RTMP_HOOK_TOKEN)" >&2
  exit 1
fi
# '|' delimiter; token must not contain '|' or '&'
sed -e "s|__BACKEND_URL__|$BACKEND_URL|g" -e "s|__HOOK_TOKEN__|$RTMP_HOOK_TOKEN|g" \
  /etc/nginx/nginx.conf.template > /etc/nginx/nginx.conf
nginx -t
exec nginx -g 'daemon off;'

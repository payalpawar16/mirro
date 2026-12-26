#!/bin/sh
# Cleans the database settings before Java starts, so a small copy-paste slip on the host
# (quotes, spaces, "DB_URL=" in front, or a postgresql:// address) does not stop the deploy.
# It never prints the password.

trim() {
  printf '%s' "$1" | sed -e 's/\r//g' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e "s/^[\"']//" -e "s/[\"']\$//" -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

DB_USER="$(trim "${DB_USER:-}")"
DB_PASSWORD="$(trim "${DB_PASSWORD:-}")"
for name in JWT_SECRET INTERNAL_API_SECRET SYNC_INTERNAL_URL CORS_ORIGINS EVAL_ENABLED; do
  eval "value=\${$name:-}"
  [ -n "$value" ] && export "$name=$(trim "$value")"
done

url="$(trim "${DB_URL:-}")"
url="${url#DB_URL=}"
url="$(trim "$url")"

case "$url" in
  jdbc:*) ;;
  postgresql://*|postgres://*)
    rest="${url#*://}"
    case "$rest" in
      *@*)
        creds="${rest%%@*}"
        rest="${rest#*@}"
        [ -z "$DB_USER" ] && DB_USER="${creds%%:*}"
        [ -z "$DB_PASSWORD" ] && DB_PASSWORD="${creds#*:}"
        ;;
    esac
    url="jdbc:postgresql://$rest"
    echo "Note: DB_URL was a postgresql:// address; converted it to the jdbc: form."
    ;;
esac

case "$url" in
  jdbc:postgresql://*) ;;
  *)
    echo "ERROR: DB_URL must look like jdbc:postgresql://HOST/DATABASE?sslmode=require"
    echo "ERROR: the value currently starts with: $(printf '%s' "$url" | cut -c1-8)"
    exit 1
    ;;
esac

export DB_URL="$url" DB_USER DB_PASSWORD
hostpart="${url#jdbc:postgresql://}"
echo "Database: ${hostpart%%\?*} as user '${DB_USER}'"
exec java -jar /app/app.jar

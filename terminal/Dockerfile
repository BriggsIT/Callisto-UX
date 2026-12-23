# Web terminal: ttyd 1.7.7 (latest upstream release) and the OpenSSH 10.6 client,
# from Alpine 3.25.0's packages (~ = that version, any Alpine patch revision).
FROM alpine:3.25.0
# upgrade first: apk add alone never updates what the base image already has (libcrypto3, musl),
# so without it a rebuild would not pick up their security fixes.
RUN apk upgrade --no-cache \
 && apk add --no-cache ttyd~1.7.7 openssh-client-default~10.6 \
 && adduser -D -u 1000 terminal
# Same uid as myserver on the host, so the mode-600 key in keys/ is readable.
USER terminal

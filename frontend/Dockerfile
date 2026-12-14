# syntax=docker/dockerfile:1
# Збирає статику фронтенду і копіює її у спільний volume (/out), який роздає Nginx.

FROM node:22-alpine AS build
WORKDIR /src
COPY build.js ./
COPY public ./public
RUN node build.js

FROM alpine:3.20
COPY --from=build /src/dist /dist
CMD ["sh", "-c", "find /out -mindepth 1 -delete && cp -a /dist/. /out/ && echo 'Frontend assets copied to volume'"]

FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

FROM alpine:3.24

RUN apk add --no-cache libstdc++ libatomic \
    && addgroup -S node \
    && adduser -S node -G node

WORKDIR /app

COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules ./node_modules


COPY index.js .

USER node

EXPOSE 8080

CMD ["node", "index.js"]

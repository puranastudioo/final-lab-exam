# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /opt/nereid
COPY package*.json ./
# The optional "ca" secret is only for networks with a TLS-inspecting proxy; it never enters a layer.
RUN --mount=type=secret,id=ca,required=false NODE_EXTRA_CA_CERTS=/run/secrets/ca npm ci
COPY . .
RUN npm run build && npm test && npm prune --omit=dev
FROM node:22-bookworm-slim
WORKDIR /opt/nereid
ARG RELEASE_ID=local
ENV NODE_ENV=production HOST=0.0.0.0 RELEASE_ID=$RELEASE_ID
LABEL org.opencontainers.image.revision=$RELEASE_ID
# The service runs plain node, so package managers and their dependencies are not shipped.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build /opt/nereid/node_modules node_modules
COPY --from=build /opt/nereid/dist dist
COPY --from=build /opt/nereid/public public
COPY package.json ./
COPY data data
COPY scripts scripts
USER node
EXPOSE 3000
CMD ["node","dist/main.js"]

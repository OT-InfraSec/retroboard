FROM node:24-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Installs the pnpm version pinned in package.json ("packageManager").
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY packages/domain/package.json packages/domain/
COPY packages/okr-domain/package.json packages/okr-domain/
COPY packages/protocol/package.json packages/protocol/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build && chown -R node:node /app/apps/web/.next

# The image is immutable: never let pnpm reinstall before running a script.
ENV NODE_ENV=production pnpm_config_verify_deps_before_run=false
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["pnpm", "run", "start"]

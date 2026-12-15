FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV CI=1 EXPO_NO_TELEMETRY=1
COPY mobile/package.json mobile/package-lock.json ./mobile/
COPY mobile/scripts/patch-speech-recognition.cjs ./mobile/scripts/
RUN npm --prefix mobile ci --legacy-peer-deps --no-audit --no-fund
COPY . .
RUN npm run build && npm run build:demo

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY baseline/agents/d-langgraph/package.json baseline/agents/d-langgraph/package-lock.json ./baseline/agents/d-langgraph/
RUN npm --prefix baseline/agents/d-langgraph ci --omit=dev --no-audit --no-fund
COPY entrypoint.sh ./
COPY api ./api
COPY lib ./lib
COPY baseline ./baseline
COPY supabase/seed/products-kr.json ./supabase/seed/
COPY supabase/seed/images-kr ./supabase/seed/images-kr
COPY mobile/eas.json ./mobile/
COPY --from=web /app/mobile/dist ./mobile/dist
RUN mkdir -p /app/data /app/uploads /app/logs /app/config && chmod +x ./entrypoint.sh

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>{process.exitCode=1})"
CMD ["./entrypoint.sh"]

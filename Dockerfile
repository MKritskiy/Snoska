FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir -p /app/store && chown node:node /app/store
COPY --chown=node:node server/*.cjs ./server/
COPY --chown=node:node extension/lookup.js extension/translator.js extension/records.js ./extension/
COPY --chown=node:node extension/data/ ./extension/data/
COPY --chown=node:node extension/engine/ ./extension/engine/
COPY --chown=node:node extension/notices/ ./extension/notices/
ENV HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/store NODE_ENV=production
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/app.cjs"]

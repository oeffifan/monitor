FROM node:22-alpine
WORKDIR /app
COPY LICENSE package.json server.js plan.js ./
COPY public ./public
COPY fixtures ./fixtures
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
USER node
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://localhost:8080/api/health || exit 1
CMD ["node", "server.js"]

FROM node:22-alpine AS build
WORKDIR /workspace/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY --from=build /workspace/backend/package.json /workspace/backend/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /workspace/backend/dist ./dist
COPY frontend /app/frontend
ENV PORT=5000
EXPOSE 5000
CMD ["node", "dist/index.js"]

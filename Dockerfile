FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y openssl
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema api/prisma/schema.prisma
CMD ["sh", "-c", "npx prisma db push --schema api/prisma/schema.prisma --skip-generate && npm start"]

FROM node:22-slim

# ffmpeg: converte os áudios gravados no painel para o formato de áudio do WhatsApp
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production \
    TZ=America/Sao_Paulo \
    PORT=3000 \
    DATA_DIR=/app/data

# Tudo que precisa sobreviver a uma atualização fica aqui (banco, logins do WhatsApp, fotos/áudios)
VOLUME /app/data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/saude').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]

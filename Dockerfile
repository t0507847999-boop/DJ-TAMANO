FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv chromium \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/pdf

WORKDIR /app
COPY package.json package-lock.json requirements-pdf.txt ./
RUN npm ci --omit=dev && /opt/pdf/bin/pip install --no-cache-dir -r requirements-pdf.txt

COPY *.mjs contract-pdf.py ./
COPY admin/ ./admin/
RUN test -f /app/google-calendar-server.mjs \
    && test -f /app/admin/google-calendar.mjs \
    && node --check /app/server.mjs \
    && node -e "Promise.all([import('./request-handler.mjs'), import('./admin-server.mjs'), import('./google-calendar-server.mjs')]).then(() => console.log('Docker build module check passed'))"
ENV NODE_ENV=production TAMANO_PYTHON=/opt/pdf/bin/python TAMANO_QUOTE_CHROMIUM=/usr/bin/chromium
USER node
EXPOSE 10000
CMD ["node", "server.mjs"]

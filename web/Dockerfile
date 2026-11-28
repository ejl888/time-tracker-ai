# The web app as static files, served by nginx as a non-root user on port 8080.

FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.30-alpine
# Links the GHCR package to the repository.
LABEL org.opencontainers.image.source=https://github.com/ejl888/time-tracker-ai
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080

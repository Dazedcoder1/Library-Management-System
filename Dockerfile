# 1. Build the web app
FROM node:22-alpine AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. Build the server, with the web app bundled inside
FROM eclipse-temurin:21-jdk AS server
WORKDIR /app/backend
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
RUN ./mvnw -q -B dependency:go-offline
COPY backend/src src
COPY --from=web /app/frontend/dist /app/frontend/dist
RUN ./mvnw -q -B -DskipTests package

# 3. Run it
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 shelfwise && mkdir -p /app/data && chown shelfwise /app/data
COPY --from=server /app/backend/target/shelfwise-*.jar app.jar
USER shelfwise
EXPOSE 8080
# Let the JVM use most of a small container's memory (the default is a quarter).
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
ENTRYPOINT ["java", "-jar", "/app/app.jar"]

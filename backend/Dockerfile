# The backend as a layered Spring Boot app, run as a non-root user. Tests run in CI's backend job, not here.

FROM eclipse-temurin:25-jdk-alpine AS build
WORKDIR /app
COPY mvnw pom.xml ./
COPY .mvn .mvn
RUN ./mvnw -B -q dependency:go-offline
COPY lombok.config ./
COPY src src
RUN ./mvnw -B -q package -DskipTests \
    && java -Djarmode=tools -jar target/timetracker-*.jar extract --layers --launcher --destination extracted

FROM eclipse-temurin:25-jre-alpine
# Links the GHCR package to the repository.
LABEL org.opencontainers.image.source=https://github.com/ejl888/time-tracker-ai
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
# From least to most often changed, so an update mostly replaces the last layer.
COPY --from=build /app/extracted/dependencies/ ./
COPY --from=build /app/extracted/spring-boot-loader/ ./
COPY --from=build /app/extracted/snapshot-dependencies/ ./
COPY --from=build /app/extracted/application/ ./
USER app
# Decision 22: a heap of 128 MB in a container of 320 MB; the compose file may override this.
ENV JAVA_TOOL_OPTIONS="-Xmx128m -XX:MaxMetaspaceSize=96m -XX:+ExitOnOutOfMemoryError"
# 8080 is the API, 8081 the health check (never forwarded by nginx).
EXPOSE 8080 8081
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]

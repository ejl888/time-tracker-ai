package nl.codeable.timetracker.sync;

import static java.util.concurrent.TimeUnit.NANOSECONDS;
import static java.util.concurrent.TimeUnit.SECONDS;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;

/**
 * An open {@code GET /api/events} stream, read line by line in a background thread, so a test waits with a timeout and
 * never hangs.
 */
public final class EventStream implements AutoCloseable {

    /** One SSE event: the lines of a block up to a blank line, comments left out. */
    public record Event(String name, String data) {}

    /** Put in the queue when the server ends the stream; a line read from the stream never holds a NUL. */
    private static final String END_OF_STREAM = "\0end of stream";

    private final HttpResponse<InputStream> response;
    private final BlockingQueue<String> lines = new LinkedBlockingQueue<>();
    private boolean ended;

    private EventStream(HttpResponse<InputStream> response) {
        this.response = response;
        Thread.ofVirtual().start(this::readLines);
    }

    /** Opens the stream; returns once the response headers are in, so the server knows the stream from then on. */
    public static EventStream open(HttpClient client, int serverPort) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + serverPort + "/api/events"))
                .header("Accept", "text/event-stream")
                .GET()
                .build();
        return new EventStream(
                client.sendAsync(request, BodyHandlers.ofInputStream()).get(5, SECONDS));
    }

    /** A client for event streams: plain HTTP/1.1, as the browser uses behind nginx. */
    public static HttpClient newClient() {
        return HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
    }

    public int status() {
        return response.statusCode();
    }

    public Optional<String> contentType() {
        return response.headers().firstValue("Content-Type");
    }

    /** The next event with a name or data, skipping comments; empty when none comes in time or the stream ended. */
    public Optional<Event> nextEvent(Duration timeout) throws InterruptedException {
        var deadline = System.nanoTime() + timeout.toNanos();
        String name = null;
        String data = null;
        while (true) {
            var line = nextLine(deadline);
            if (line == null) {
                return Optional.empty();
            }
            if (line.isEmpty()) {
                if (name != null || data != null) {
                    return Optional.of(new Event(name, data));
                }
            } else if (line.startsWith("event:")) {
                name = valueOf(line, "event:");
            } else if (line.startsWith("data:")) {
                data = data == null ? valueOf(line, "data:") : data + "\n" + valueOf(line, "data:");
            }
        }
    }

    /** Whether a comment line (one starting with {@code :}) with the given text comes in time. */
    public boolean awaitComment(String text, Duration timeout) throws InterruptedException {
        var deadline = System.nanoTime() + timeout.toNanos();
        while (true) {
            var line = nextLine(deadline);
            if (line == null) {
                return false;
            }
            if (line.startsWith(":") && valueOf(line, ":").equals(text)) {
                return true;
            }
        }
    }

    /** Whether the server ends the stream in time. */
    public boolean awaitEnd(Duration timeout) throws InterruptedException {
        var deadline = System.nanoTime() + timeout.toNanos();
        while (nextLine(deadline) != null) {
            // skip what comes before the end
        }
        return ended;
    }

    /** The next line, or null at the deadline or the end of the stream. */
    private String nextLine(long deadline) throws InterruptedException {
        if (ended) {
            return null;
        }
        var line = lines.poll(Math.max(0, deadline - System.nanoTime()), NANOSECONDS);
        if (END_OF_STREAM.equals(line)) {
            ended = true;
            return null;
        }
        return line;
    }

    private static String valueOf(String line, String field) {
        var value = line.substring(field.length());
        return value.startsWith(" ") ? value.substring(1) : value;
    }

    private void readLines() {
        try (var reader = new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                lines.add(line);
            }
        } catch (IOException | UncheckedIOException e) {
            // closed by the test or cut off by the server: both end the stream
        } finally {
            lines.add(END_OF_STREAM);
        }
    }

    @Override
    public void close() {
        try {
            response.body().close();
        } catch (IOException e) {
            // already closed
        }
    }
}

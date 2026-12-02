package nl.codeable.timetracker.sync.api;

import java.io.IOException;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
import nl.codeable.timetracker.record.domain.RecordStored;
import org.springframework.context.SmartLifecycle;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter.SseEventBuilder;

/**
 * The open event streams (decision 20). A stream only says that something changed; the device fetches the change
 * itself with {@code GET /api/changes}.
 */
@Slf4j
@Component
class ChangeEvents implements SmartLifecycle {

    private final Set<SseEmitter> emitters = new CopyOnWriteArraySet<>();
    private volatile boolean running;

    /**
     * A stream without timeout: it stays open until the device leaves or the application stops. Spring sends the
     * response headers only with the first data, so a comment opens the stream right away.
     *
     * <p>A stream opened while stopping would keep the graceful shutdown waiting, so it ends right away. It is added
     * before checking, so a stream that races with {@link #stop()} is ended by one of the two.
     */
    SseEmitter connect() {
        var emitter = new SseEmitter(0L);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(error -> emitters.remove(emitter));
        emitters.add(emitter);
        if (!running) {
            end(emitter);
            return emitter;
        }
        send(emitter, SseEmitter.event().comment("connected"));
        return emitter;
    }

    /** After commit, so a device that fetches the change right away finds it. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void announce(RecordStored stored) {
        sendToAll(() -> SseEmitter.event().name("changed").data(stored.sequence()));
    }

    /** Keeps quiet streams open behind proxies and finds devices that left without closing their stream. */
    @Scheduled(fixedRateString = "${timetracker.events.heartbeat:25s}")
    void heartbeat() {
        sendToAll(() -> SseEmitter.event().comment("heartbeat"));
    }

    /** A new event per stream: a builder appends to itself when sent, so it can't be shared. */
    private void sendToAll(Supplier<SseEventBuilder> event) {
        emitters.forEach(emitter -> send(emitter, event.get()));
    }

    /** A failed send means the device is gone; Spring ends the request, so the stream is only dropped here. */
    private void send(SseEmitter emitter, SseEventBuilder event) {
        try {
            emitter.send(event);
        } catch (IOException | IllegalStateException e) {
            log.debug("Dropping an event stream: {}", e.getMessage());
            emitters.remove(emitter);
        }
    }

    @Override
    public void start() {
        running = true;
    }

    /** A graceful shutdown waits for open requests, and a stream never ends by itself, so end them all first. */
    @Override
    public void stop() {
        running = false;
        emitters.forEach(this::end);
    }

    /** Only the one that removes the stream ends it, so a stream is never dropped without being ended. */
    private void end(SseEmitter emitter) {
        if (emitters.remove(emitter)) {
            emitter.complete();
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }
}

package nl.codeable.timetracker.sync.api;

import static org.springframework.http.MediaType.TEXT_EVENT_STREAM_VALUE;

import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequiredArgsConstructor
class EventsController {

    private final ChangeEvents changeEvents;

    /** Announces every stored change by its sequence number, as event {@code changed}. */
    @GetMapping(path = "/api/events", produces = TEXT_EVENT_STREAM_VALUE)
    SseEmitter events() {
        return changeEvents.connect();
    }
}

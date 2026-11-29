package nl.codeable.timetracker.sync.api;

import lombok.RequiredArgsConstructor;
import nl.codeable.timetracker.sync.domain.ChangesService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
class ChangesController {

    private final ChangesService changesService;
    private final ChangesPageMapper mapper;

    /** Every record changed after {@code since}; the device asks again with the page's sequence while more follow. */
    @GetMapping("/api/changes")
    ChangesPage changes(@RequestParam(defaultValue = "0") long since, @RequestParam(defaultValue = "500") int limit) {
        return mapper.toPage(changesService.since(since, limit));
    }
}

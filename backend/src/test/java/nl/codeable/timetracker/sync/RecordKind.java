package nl.codeable.timetracker.sync;

/** The record types of docs/data-model.md, each with its PUT path. */
enum RecordKind {
    LABEL("/api/labels/{id}"),
    ENTRY("/api/entries/{id}"),
    CONTRACT("/api/contracts/{id}"),
    EXPECTED_HOURS("/api/expected-hours/{id}");

    private final String path;

    RecordKind(String path) {
        this.path = path;
    }

    String path() {
        return path;
    }

    /** The kind of a step text: "label", "entry", "contract" or "expected hours", with or without "a"/"an". */
    static RecordKind named(String text) {
        return switch (text.replaceFirst("^an? ", "")) {
            case "label" -> LABEL;
            case "entry" -> ENTRY;
            case "contract" -> CONTRACT;
            case "expected hours" -> EXPECTED_HOURS;
            default -> throw new IllegalArgumentException("No record kind " + text);
        };
    }
}

# Stories: US-09, US-10
Feature: Suggestions for the label and description of an entry
  Typing a few letters in Label or Description suggests labels and earlier descriptions, so recurring work is
  logged quickly. Picking a description also fills in the label used with it last time.

  Background:
    Given today is 2026-11-25
    And these labels:
      | label    | billable |
      | Project  | yes      |
      | Support  | yes      |
      | Meeting  | yes      |
      | Lunch    | no       |
      | Projects | yes      |

  Rule: Labels that contain the typed letters are suggested, those that start with them first, then by name

    Scenario: Suggested labels for a few letters
      When I type "pro" in Label
      Then the suggested labels are:
        | label    |
        | Project  |
        | Projects |

    Scenario: Labels that start with the letters come before those that only contain them
      When I type "p" in Label
      Then the suggested labels are:
        | label    |
        | Project  |
        | Projects |
        | Support  |

    Scenario: Upper and lower case do not matter
      When I type "SUP" in Label
      Then the suggested labels are:
        | label   |
        | Support |

    Scenario: A deleted label is not suggested
      Given I delete the label Support
      When I type "sup" in Label
      Then no labels are suggested

  Rule: A typed name that matches a label exactly, ignoring case, is that label

    Scenario Outline: Typed label names
      When I type "<typed>" in Label without picking a suggestion
      Then the label is <result>

      Examples:
        | typed      | result           |
        | Lunch      | Lunch            |
        | lunch      | Lunch            |
        | "  Lunch " | Lunch            |
        | Lun        | not found        |
        | Travel     | not found        |

    Scenario: A deleted label cannot be typed
      Given I delete the label Lunch
      When I type "Lunch" in Label without picking a suggestion
      Then the label is not found

  Rule: Earlier descriptions with the typed letters are suggested once each, an exact match first, then the most recent

    Background:
      Given these entries:
        | date       | start | end   | description        | label   |
        | 2026-11-02 | 09:00 | 10:00 | Invoice export API | Project |
        | 2026-11-16 | 09:00 | 10:00 | Daily standup      | Meeting |
        | 2026-11-23 | 09:00 | 10:00 | Customer call      | Support |
        | 2026-11-24 | 08:30 | 08:45 | Daily standup      | Meeting |
        | 2026-11-24 | 09:00 | 12:00 | Invoice export api | Support |
        | 2026-11-24 | 12:00 | 12:30 | Lunch              | Lunch   |

    Scenario: Suggested descriptions for a few letters
      When I type "in" in Description
      Then the suggested descriptions are:
        | description        | label   |
        | Invoice export api | Support |

    Scenario: The same description is suggested once, with the label it was used with last
      When I type "standup" in Description
      Then the suggested descriptions are:
        | description   | label   |
        | Daily standup | Meeting |

    Scenario: Descriptions are matched anywhere, most recently used first
      When I type "c" in Description
      Then the suggested descriptions are:
        | description        | label   |
        | Lunch              | Lunch   |
        | Invoice export api | Support |
        | Customer call      | Support |

    Scenario: At most six descriptions are suggested
      Given these entries:
        | date       | start | end   | description | label   |
        | 2026-11-25 | 09:00 | 09:10 | Task 1      | Project |
        | 2026-11-25 | 09:10 | 09:20 | Task 2      | Project |
        | 2026-11-25 | 09:20 | 09:30 | Task 3      | Project |
        | 2026-11-25 | 09:30 | 09:40 | Task 4      | Project |
        | 2026-11-25 | 09:40 | 09:50 | Task 5      | Project |
        | 2026-11-25 | 09:50 | 10:00 | Task 6      | Project |
        | 2026-11-25 | 10:00 | 10:10 | Task 7      | Project |
      When I type "task" in Description
      Then the suggested descriptions are:
        | description | label   |
        | Task 7      | Project |
        | Task 6      | Project |
        | Task 5      | Project |
        | Task 4      | Project |
        | Task 3      | Project |
        | Task 2      | Project |

    Scenario: A deleted entry's description is not suggested
      When I delete the entry on 2026-11-23
      And I type "customer" in Description
      Then no descriptions are suggested

    Scenario: A description whose last label is deleted comes without a label
      Given I delete the label Support
      When I type "customer" in Description
      Then the suggested descriptions are:
        | description   | label |
        | Customer call |       |

    Scenario: With nothing typed, the most recent descriptions are suggested, without empty ones
      Given these entries:
        | date       | start | end   | label   |
        | 2026-11-25 | 09:00 | 10:00 | Project |
      When I type "" in Description
      Then the suggested descriptions are:
        | description        | label   |
        | Lunch              | Lunch   |
        | Invoice export api | Support |
        | Daily standup      | Meeting |
        | Customer call      | Support |

    Scenario: A description that matches the typed text exactly comes first
      Given these entries:
        | date       | start | end   | description         | label   |
        | 2026-11-25 | 09:00 | 10:00 | Customer call notes | Meeting |
      When I type "customer call" in Description
      Then the suggested descriptions are:
        | description         | label   |
        | Customer call       | Support |
        | Customer call notes | Meeting |

    Scenario: Descriptions that differ only in spaces around them are suggested once, without those spaces
      Given an entry on 2026-11-25 from 09:00 to 09:15 described " Daily standup  " labelled Meeting
      When I type "standup" in Description
      Then the suggested descriptions are:
        | description   | label   |
        | Daily standup | Meeting |

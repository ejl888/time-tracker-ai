# Stories: US-24
Feature: Sync between devices
  The laptop and the phone each keep their own data and stay in sync through the backend.

  Background:
    Given the laptop and the phone are connected to the backend

  Scenario: A change on one device shows on the other
    When I add the label "Support" on the laptop
    Then the phone has the label "Support"

  Scenario Outline: Every kind of record syncs
    When I add <a record> on the laptop
    Then the phone has the same <record>

    Examples:
      | a record       | record         |
      | a label        | label          |
      | an entry       | entry          |
      | a contract     | contract       |
      | expected hours | expected hours |

  Scenario: Changes made offline are sent once the backend can be reached
    Given the phone is offline
    When I add the label "Support" on the phone
    And I rename the label "Support" to "Helpdesk" on the phone
    Then the laptop has no label "Support" or "Helpdesk"
    When the phone is online again
    Then the laptop has the label "Helpdesk"

  Scenario: The change that reaches the backend last wins
    Given the label "Support" is on both devices
    And the phone is offline
    When I rename the label "Support" to "Service desk" on the laptop
    And I rename the label "Support" to "Helpdesk" on the phone
    And the phone is online again
    Then both devices have the label "Helpdesk"

  Scenario: The last change wins for the whole record, not per field
    Given the billable label "Support" is on both devices
    And the phone is offline
    When I make the label "Support" non-billable on the laptop
    And I rename the label "Support" to "Helpdesk" on the phone
    And the phone is online again
    Then both devices have the billable label "Helpdesk"

  Scenario: A deletion reaches the other device
    Given the label "Support" is on both devices
    When I delete the label "Support" on the laptop
    Then the label "Support" is deleted on the phone

  Scenario: A device catches up when it is online again
    Given the phone is offline
    When I add the label "Support" on the laptop
    And the phone is online again
    Then the phone has the label "Support"

  Scenario: A device catches up when the app opens
    Given the app on the phone is closed
    When I add the label "Support" on the laptop
    And I open the app on the phone
    Then the phone has the label "Support"

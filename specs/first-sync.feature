# Stories: US-24
Feature: First sync of a device
  A device that has data from before it used the backend keeps it, and gets the data the backend has.

  Scenario: The first sync keeps the data of both sides
    Given the phone is connected to the backend
    And the backend has the label "Meeting" from the phone
    And the laptop has the label "Support" from before it used the backend
    When the laptop connects to the backend for the first time
    Then both devices have the labels "Meeting" and "Support"

package nl.codeable.timetracker.sync;

import static io.cucumber.junit.platform.engine.Constants.FEATURES_PROPERTY_NAME;
import static io.cucumber.junit.platform.engine.Constants.GLUE_PROPERTY_NAME;

import org.junit.platform.suite.api.ConfigurationParameter;
import org.junit.platform.suite.api.IncludeEngines;
import org.junit.platform.suite.api.Suite;

/**
 * Runs the shared specs on Cucumber-JVM. Only finished scenarios are listed, as Cucumber-JVM fails on undefined
 * steps. The list lives here, not in junit-platform.properties, so only this suite runs them and Surefire doesn't run
 * them a second time.
 */
@Suite
@IncludeEngines("cucumber")
@ConfigurationParameter(key = FEATURES_PROPERTY_NAME, value = "../specs/sync.feature,../specs/first-sync.feature")
@ConfigurationParameter(key = GLUE_PROPERTY_NAME, value = "nl.codeable.timetracker")
class CucumberTest {}

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Temporal } from 'temporal-polyfill'
import { systemClock } from './domain/clock.ts'
import { EntriesPage } from './entries/EntriesPage.tsx'
import { Menu } from './Menu.tsx'
import { scrollToTop } from './scrollToTop.ts'
import { createServices } from './services.ts'
import { SettingsPage } from './settings/SettingsPage.tsx'
import { StorageAlert } from './StorageAlert.tsx'
import { SyncStatus } from './SyncStatus.tsx'
import { startLiveUpdates } from './sync/liveUpdates.ts'
import { startOtherTabUpdates } from './sync/otherTabs.ts'
import { startSyncTriggers } from './sync/triggers.ts'

type Screen = 'entries' | 'settings'

const screens: { screen: Screen; title: string }[] = [
  { screen: 'entries', title: 'Overview' },
  { screen: 'settings', title: 'Settings' },
]

/** Services and the time zone, set up once when the app starts. */
function setUp() {
  return { ...createServices(), timeZone: Temporal.Now.timeZoneId() }
}

function App() {
  const [app] = useState(setUp)
  const [active, setActive] = useState<Screen>('entries')
  const [focusMenu, setFocusMenu] = useState(false)
  const syncRevision = useSyncExternalStore(
    app.sync.subscribe,
    app.sync.revision,
  )

  // Catch up with the other devices when the app starts, comes back online or comes to the foreground, and when the
  // backend says another device changed something (not where the browser has no EventSource, e.g. jsdom in tests).
  // Show what another tab of this browser changed right away.
  useEffect(() => {
    const stopTriggers = startSyncTriggers(app.sync, window)
    const stopOtherTabs = startOtherTabUpdates(app.sync, window)
    const stopLiveUpdates =
      'EventSource' in window ? startLiveUpdates(app.sync, window) : undefined
    void app.sync.syncNow()
    return () => {
      stopTriggers()
      stopOtherTabs()
      stopLiveUpdates?.()
      app.sync.stop()
    }
  }, [app])

  function goTo(screen: Screen) {
    setActive(screen)
    setFocusMenu(false)
  }

  function goToFromMenu(screen: Screen) {
    if (screen === active) return
    setActive(screen)
    setFocusMenu(true)
    scrollToTop()
  }

  // On phones the bar at the top holds the menu and the sync status; the styles show the copy of the layout.
  const menu = (
    <>
      <Menu
        screens={screens}
        current={active}
        onGoTo={goToFromMenu}
        focused={focusMenu}
      />
      <SyncStatus sync={app.sync} className="in-bar" />
    </>
  )

  return (
    <main className="wrap">
      <StorageAlert status={app.storageStatus} />
      <header className="app">
        <h1 className="brand">Timetracker</h1>
        <SyncStatus sync={app.sync} className="in-header" />
        <nav className="tabs">
          {screens.map(({ screen, title }) => (
            <button
              key={screen}
              type="button"
              aria-pressed={active === screen}
              onClick={() => goTo(screen)}
            >
              {title}
            </button>
          ))}
        </nav>
      </header>
      {active === 'entries' ? (
        <EntriesPage
          entries={app.entries}
          labels={app.labels}
          contracts={app.contracts}
          clock={systemClock}
          timeZone={app.timeZone}
          syncRevision={syncRevision}
          menu={menu}
        />
      ) : (
        <SettingsPage
          contracts={app.contracts}
          labels={app.labels}
          clock={systemClock}
          timeZone={app.timeZone}
          syncRevision={syncRevision}
          menu={menu}
        />
      )}
    </main>
  )
}

export default App

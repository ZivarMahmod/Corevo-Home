"""R3 app policy for the singleton TV bridge. All TV I/O is injected."""

from dataclasses import dataclass
from threading import Lock
from time import monotonic
from typing import Callable, Mapping


GRACE_SECONDS = 120
MAX_SAMPLE_AGE = 1.0
MAX_OBSERVATION_GAP = 3.5
DEADLINE_TOLERANCE = 5.0
COOLDOWN_SECONDS = 120
SYSTEM_PREFIXES = ('org.tizen.', 'com.samsung.', 'vetrotvapp', 'GarageHome.', 'GaragePlay.', 'CorevoHome.')
MEDIA_APPS = frozenset({'IF0phQzw47.ZinaTV', 'rJeHak5zRg.Spotify',
                        'xvvl3S1TT1.TizenTubeStandalone', 'xvvl3S1bvH.TizenBrewStandalone'})


@dataclass(frozen=True)
class Instance:
    app_id: str
    boot_id: str
    context_id: str
    pid: int
    start_ticks: int


@dataclass(frozen=True)
class App:
    instance: Instance
    media: str = 'unknown'
    media_at: float | None = None


@dataclass(frozen=True)
class Snapshot:
    """Times are Giada monotonic receive/observation bounds, never TV wall time."""

    observed_at: float
    boot_id: str
    power_state: str
    full_app: str
    partial_app: str | None
    context_known: bool
    apps: Mapping[str, App]


@dataclass(frozen=True)
class Departure:
    instance: Instance
    generation: int
    deadline: float | None


@dataclass(frozen=True)
class Stop:
    instance: Instance
    generation: int
    expires_at: float


class Lifecycle:
    def __init__(self, read_snapshot: Callable[[], Snapshot], *, eligible_apps=(),
                 request_guarded_stop=None, clock=monotonic, enabled=False, on_decision=None):
        self.read_snapshot = read_snapshot
        self.request_guarded_stop = request_guarded_stop
        self.clock = clock
        self.enabled = enabled is True
        self.on_decision = on_decision or (lambda event: None)
        self.allowlist = frozenset(eligible_apps) - MEDIA_APPS
        self.allowlist = frozenset(app for app in self.allowlist if not app.startswith(SYSTEM_PREFIXES))
        self._tick_lock = Lock()
        self._state_lock = Lock()
        self._generation = 0
        self._last = None
        self._last_contact = None
        self._departed = {}
        self._cooldown = {}
        self._exceptions = set()

    def _fresh(self, observed_at, at):
        return isinstance(observed_at, (int, float)) and 0 <= at - observed_at <= MAX_SAMPLE_AGE

    def _valid(self, sample, at):
        return (isinstance(sample, Snapshot) and self._fresh(sample.observed_at, at) and
                sample.boot_id and sample.power_state == 'on' and sample.full_app and
                isinstance(sample.partial_app, str) and sample.context_known is True)

    def _read(self):
        try:
            return self.read_snapshot()
        except (OSError, RuntimeError, ValueError):
            return None

    def _known_app(self, sample, app_id):
        app = sample.apps.get(app_id)
        if not isinstance(app, App):
            return None
        instance = app.instance
        if (instance.app_id == app_id and instance.boot_id == sample.boot_id and instance.context_id and
                isinstance(instance.pid, int) and instance.pid > 0 and
                isinstance(instance.start_ticks, int) and instance.start_ticks > 0):
            return app
        return None

    def _media(self, app, at):
        if app and self._fresh(app.media_at, at) and app.media in ('inactive', 'active'):
            return app.media
        return 'unknown'

    @staticmethod
    def _overlay(sample):
        return bool(sample.partial_app and sample.partial_app != sample.full_app)

    def _report(self, app_id, status, **fields):
        event = {'appId': app_id, 'status': status, **fields}
        try:
            self.on_decision(event)
        except (OSError, RuntimeError, ValueError):
            pass
        return event

    def set_policy(self, enabled, exceptions=()):
        if not isinstance(enabled, bool):
            raise ValueError('enabled must be a boolean')
        with self._state_lock:
            self.enabled = enabled
            self._exceptions = set(exceptions) & self.allowlist
            self._generation += 1
            self._departed.clear()

    def note_launch(self, app_id):
        """Call under the same external writer lock as all bridge mutations."""
        with self._state_lock:
            self._generation += 1
            self._departed.clear()
            if self._last and self._last.full_app == app_id:
                self._last = None

    def _update(self, sample, at):
        previous = self._last
        if not self._valid(sample, at):
            self._departed.clear()
            self._last = None
            self._last_contact = None
            return
        self._last_contact = sample.observed_at
        if (previous is None or sample.boot_id != previous.boot_id or
                not 0 <= sample.observed_at - previous.observed_at <= MAX_OBSERVATION_GAP or
                self._overlay(sample) or self._overlay(previous)):
            self._departed.clear()
            if previous and sample.boot_id != previous.boot_id:
                self._cooldown.clear()
            self._last = sample
            return
        self._last = sample
        self._departed.pop(sample.full_app, None)
        allowed = self.allowlist - self._exceptions
        for app_id in tuple(self._departed):
            job = self._departed[app_id]
            app = self._known_app(sample, app_id)
            if app_id not in allowed or not app or app.instance != job.instance or job.generation != self._generation:
                del self._departed[app_id]
            elif self._media(app, at) != 'inactive':
                self._departed[app_id] = Departure(job.instance, job.generation, None)
            elif job.deadline is None:
                self._departed[app_id] = Departure(job.instance, job.generation, sample.observed_at + GRACE_SECONDS)
                self._report(app_id, 'grace-started', reason='verified-inactive', seconds=GRACE_SECONDS)
        app_id = previous.full_app
        if app_id == sample.full_app or app_id not in allowed or self._cooldown.get(app_id, 0) > at:
            return
        old_app = self._known_app(previous, app_id)
        app = self._known_app(sample, app_id)
        if not old_app or not app or old_app.instance != app.instance:
            return
        deadline = sample.observed_at + GRACE_SECONDS if self._media(app, at) == 'inactive' else None
        self._departed[app_id] = Departure(app.instance, self._generation, deadline)
        if deadline is not None:
            self._report(app_id, 'grace-started', reason='verified-departure', seconds=GRACE_SECONDS,
                         observationIntervalMs=round(1000 * (sample.observed_at - previous.observed_at)))

    def tick(self):
        """Invoke at up to 1 Hz from the bridge. Never queue a second tick."""
        if not self._tick_lock.acquire(blocking=False):
            return None
        try:
            if not self.allowlist:
                return None
            sample = self._read()
            at = self.clock()
            with self._state_lock:
                self._update(sample, at)
                eligible = [(job.deadline, app_id, job) for app_id, job in self._departed.items()
                            if job.deadline is not None and job.deadline <= at]
                if not eligible:
                    return None
                deadline, app_id, job = min(eligible)
                del self._departed[app_id]
                if at > deadline + DEADLINE_TOLERANCE:
                    return self._report(app_id, 'expired')
                if not self.enabled or self.request_guarded_stop is None:
                    return self._report(app_id, 'observed-would-close')
                stop = Stop(job.instance, job.generation, deadline + DEADLINE_TOLERANCE)

            def guard():
                """Writer calls this under its lock immediately before conditional TV dispatch."""
                fresh = self._read()
                now = self.clock()
                with self._state_lock:
                    if (not self.enabled or not self._valid(fresh, now) or now > stop.expires_at or
                            stop.generation != self._generation or self._overlay(fresh) or
                            fresh.full_app == app_id or app_id in self._exceptions):
                        return False
                    app = self._known_app(fresh, app_id)
                    return bool(app and app.instance == stop.instance and self._media(app, now) == 'inactive')

            # The callback must provide TV-side identity/focus conditions and readback.
            # A plain stop-by-app-ID route does not meet this contract.
            try:
                result = self.request_guarded_stop(stop, guard)
            except (OSError, RuntimeError, ValueError):
                result = {'status': 'outcome_unknown'}
            status = result.get('status') if isinstance(result, dict) else None
            if status not in ('stopped', 'changed-before-stop', 'restarted-or-replaced', 'outcome_unknown', 'blocked'):
                status = 'outcome_unknown'
            with self._state_lock:
                self._cooldown[app_id] = self.clock() + COOLDOWN_SECONDS
            return self._report(app_id, status)
        finally:
            self._tick_lock.release()

    def status(self):
        with self._state_lock:
            at = self.clock()
            healthy = self._last_contact is not None and 0 <= at - self._last_contact <= MAX_OBSERVATION_GAP
            eligible = len(self.allowlist - self._exceptions) if self.request_guarded_stop is not None else 0
            return {'enabled': self.enabled, 'contact': 'online' if healthy else 'paused', 'location': 'giada',
                    'seconds': GRACE_SECONDS, 'eligible': eligible, 'protected': len(MEDIA_APPS) + len(self._exceptions),
                    'unknown': len(self.allowlist - self._exceptions) if self.request_guarded_stop is None else 0,
                    'active': bool(self.enabled and healthy and eligible),
                    'apps': {app: {'remainingMs': max(0, round(1000 * (job.deadline - at))) if job.deadline is not None else None,
                                    'reason': None if job.deadline is not None else 'media-unknown'}
                             for app, job in self._departed.items()}}


def create_lifecycle(read_snapshot, **options):
    return Lifecycle(read_snapshot, **options)

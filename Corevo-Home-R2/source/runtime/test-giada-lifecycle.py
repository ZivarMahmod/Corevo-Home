import unittest

from giada_lifecycle import App, Instance, Snapshot, create_lifecycle


CANDIDATE = 'CorevoTools.Utility'
HOME = 'GarageHome.launcher'
YOUTUBE = 'xvvl3S1TT1.TizenTubeStandalone'


class TV:
    def __init__(self):
        self.now = 10.0
        self.foreground = CANDIDATE
        self.partial = ''
        self.boot = 'boot-1'
        self.context = 'context-1'
        self.start = 33
        self.age = 0.0
        self.power = 'on'
        self.media = 'inactive'
        self.media_age = 0.0
        self.commands = []
        self.events = []
        self.race = None
        self.reads = 0

    def snapshot(self):
        self.reads += 1
        instance = Instance(CANDIDATE, self.boot, self.context, 31, self.start)
        return Snapshot(self.now - self.age, self.boot, self.power, self.foreground, self.partial, True,
                        {CANDIDATE: App(instance, self.media, self.now - self.media_age)})

    def stop(self, job, guard):
        if self.race:
            self.race()
        if not guard():
            return {'status': 'changed-before-stop'}
        self.commands.append((job.instance, self.now))
        return {'status': 'stopped'}

    def engine(self, **kwargs):
        return create_lifecycle(self.snapshot, eligible_apps=(CANDIDATE, YOUTUBE), clock=lambda: self.now,
                                on_decision=self.events.append, **kwargs)

    def depart(self, engine):
        engine.tick()
        self.now += 1
        self.foreground = HOME
        self.partial = HOME
        engine.tick()

    def run(self, engine, seconds):
        result = None
        for _ in range(seconds):
            self.now += 1
            result = engine.tick()
        return result


class LifecycleTests(unittest.TestCase):
    def test_no_provider_does_not_claim_or_dispatch(self):
        tv = TV()
        engine = tv.engine(enabled=True)
        tv.depart(engine)
        self.assertEqual(tv.run(engine, 120)['status'], 'observed-would-close')
        self.assertFalse(engine.status()['active'])
        self.assertEqual(engine.status()['eligible'], 0)
        self.assertEqual(tv.commands, [])

    def test_guarded_backend_exact_deadline(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)
        self.assertEqual(engine.status()['apps'][CANDIDATE]['remainingMs'], 120000)
        self.assertIsNone(tv.run(engine, 119))
        self.assertEqual(tv.run(engine, 1)['status'], 'stopped')
        self.assertEqual(tv.commands[0][1], 131)
        self.assertEqual(tv.run(engine, 30), None)
        self.assertEqual(len(tv.commands), 1)

    def test_external_foreground_at_119_seconds_cancels(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)
        tv.run(engine, 118)
        tv.foreground = CANDIDATE
        tv.partial = ''
        tv.run(engine, 1)
        self.assertEqual(engine.status()['apps'], {})
        self.assertEqual(tv.run(engine, 1), None)
        self.assertEqual(tv.commands, [])

    def test_external_activation_just_before_dispatch_cancels(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)

        def change():
            tv.foreground = CANDIDATE
            tv.partial = ''

        tv.race = change
        self.assertEqual(tv.run(engine, 120)['status'], 'changed-before-stop')
        self.assertEqual(tv.commands, [])

    def test_new_bridge_generation_wins_in_writer(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)
        tv.race = lambda: engine.note_launch(CANDIDATE)
        self.assertEqual(tv.run(engine, 120)['status'], 'changed-before-stop')
        self.assertEqual(tv.commands, [])

    def test_media_idle_gets_a_new_deadline(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)
        tv.run(engine, 119)
        tv.media = 'active'
        self.assertIsNone(tv.run(engine, 150))
        tv.media = 'inactive'
        tv.run(engine, 1)
        self.assertEqual(engine.status()['apps'][CANDIDATE]['remainingMs'], 120000)
        self.assertIsNone(tv.run(engine, 119))
        self.assertEqual(tv.run(engine, 1)['status'], 'stopped')

    def test_loss_standby_overlays_boot_context_and_pid_reuse(self):
        changes = (('age', 2), ('power', 'standby'), ('partial', 'org.tizen.pin'), ('boot', 'boot-2'),
                   ('start', 34), ('context', 'context-2'))
        for name, value in changes:
            with self.subTest(name=name):
                tv = TV()
                engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
                tv.depart(engine)
                tv.run(engine, 119)
                setattr(tv, name, value)
                self.assertIsNone(tv.run(engine, 1))
                self.assertEqual(engine.status()['apps'], {})
                self.assertEqual(tv.commands, [])

    def test_disabled_clears_old_deadline(self):
        tv = TV()
        engine = tv.engine(enabled=True, request_guarded_stop=tv.stop)
        tv.depart(engine)
        tv.run(engine, 119)
        engine.set_policy(False)
        self.assertEqual(tv.run(engine, 1), None)
        self.assertEqual(tv.commands, [])

    def test_empty_coverage_does_not_poll(self):
        tv = TV()
        engine = create_lifecycle(tv.snapshot, eligible_apps=(YOUTUBE, HOME), clock=lambda: tv.now)
        self.assertIsNone(tv.run(engine, 3))
        self.assertEqual(tv.reads, 0)
        self.assertEqual(engine.status()['eligible'], 0)


if __name__ == '__main__':
    unittest.main()

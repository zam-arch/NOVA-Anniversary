"""Reference arithmetic observed in the executable, on synthetic values."""
import math
import unittest

import _paths  # noqa: F401
import glitch_ref as g


def hamilton(x, y, z, w):
    """Textbook rotation matrix of (x, y, z, w) for column vectors, column-major."""
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    m = list(g.IDENTITY)
    for c in range(3):
        for rr in range(3):
            m[4 * c + rr] = r[rr][c]
    return m


def close(a, b, eps=1e-6):
    return all(abs(x - y) <= eps for x, y in zip(a, b))


class TransformTests(unittest.TestCase):
    q = (0.18257419, 0.36514837, 0.54772256, 0.73029674)  # normalised (1,2,3,4)

    def test_local_is_conjugate_rotation(self):
        m = g.local_matrix((0, 0, 0), self.q, (1, 1, 1))
        x, y, z, w = self.q
        self.assertTrue(close(m, hamilton(-x, -y, -z, w)))
        self.assertFalse(close(m, hamilton(x, y, z, w)))

    def test_trs_order(self):
        m = g.local_matrix((1, 2, 3), (0, 0, 0.70710678, 0.70710678), (2, 1, 1))
        # conjugated +90 deg about z rotates x to -y; scale applied first
        self.assertTrue(close(g.transform_point(m, (1, 0, 0)), (1, 0, 3), 1e-6))
        self.assertTrue(close(m[12:15], (1, 2, 3)))

    def test_mat_mul_column_major(self):
        t = g.local_matrix((5, 0, 0), (0, 0, 0, 1), (1, 1, 1))
        s = g.local_matrix((0, 0, 0), (0, 0, 0, 1), (2, 2, 2))
        self.assertTrue(close(g.transform_point(g.mat_mul(t, s), (1, 1, 1)), (7, 2, 2)))


class SlerpTests(unittest.TestCase):
    def test_endpoints_and_shortest_path(self):
        a, b = (0, 0, 0, 1), (0, 0, math.sin(0.5), math.cos(0.5))
        self.assertTrue(close(g.slerp(a, b, 0), a))
        self.assertTrue(close(g.slerp(a, b, 1), b))
        nb = tuple(-v for v in b)
        self.assertTrue(close(g.slerp(a, nb, 0.5), [-v for v in g.slerp(a, b, 0.5)]))

    def test_constant_angular_speed(self):
        a, b = (0, 0, 0, 1), (0, 0, math.sin(1.0), math.cos(1.0))  # 2 rad apart
        mid = g.slerp(a, b, 0.25)
        self.assertAlmostEqual(2 * math.atan2(mid[2], mid[3]), 0.5, places=6)

    def test_near_parallel_uses_normalised_lerp(self):
        a, b = (0, 0, 0, 1), (0, 0, math.sin(0.1), math.cos(0.1))  # 1-dot < 0.05
        r = g.slerp(a, b, 0.5)
        self.assertAlmostEqual(sum(v * v for v in r), 1.0, places=12)


class SamplingTests(unittest.TestCase):
    times = [0, 100, 300]
    vals = [0.0, 10.0, 30.0]

    def test_linear_step_and_clamp(self):
        self.assertEqual(g.sample(self.times, self.vals, 1, 50), [5.0])
        self.assertEqual(g.sample(self.times, self.vals, 1, 50, interpolate=False), [0.0])
        self.assertEqual(g.sample(self.times, self.vals, 1, 100), [10.0])
        self.assertEqual(g.sample(self.times, self.vals, 1, 999), [30.0])
        self.assertEqual(g.sample([10, 20], [1.0, 2.0], 1, 0), [1.0])

    def test_timeline_ms(self):
        self.assertEqual(g.timeline_ms(1.2345), 1234)

    def test_track_types(self):
        self.assertEqual(g.TRACK_TYPES[5][1], "rotation")
        self.assertEqual(g.TRACK_TYPES[11][1], "scale.x")
        for code in g.UNSUPPORTED_TRACK_CODES:
            self.assertNotIn(code, g.TRACK_TYPES)

    def test_angle_axis(self):
        q = g.angle_quaternion(math.pi, (0, 0, 0, 1))  # no axis -> +Y
        self.assertTrue(close(q, (0, 1, 0, 0), 1e-9))
        q = g.angle_quaternion(math.pi / 2, (0.5, 0, 0, 0.8660254))
        self.assertTrue(close(q, (math.sin(math.pi / 4), 0, 0, math.cos(math.pi / 4))))


class SkinningTests(unittest.TestCase):
    def test_palette_order(self):
        j = g.local_matrix((1, 0, 0), (0, 0, 0, 1), (1, 1, 1))
        ib = g.local_matrix((0, 2, 0), (0, 0, 0, 1), (1, 1, 1))
        bsm = g.local_matrix((0, 0, 0), (0, 0, 0, 1), (3, 3, 3))
        p = g.skin_palette([j], [ib], bsm)[0]
        self.assertTrue(close(g.transform_point(p, (1, 1, 1)), (4, 5, 3)))
        p2 = g.skin_palette([j], [ib], bsm, bind_shape_applied=True)[0]
        self.assertTrue(close(g.transform_point(p2, (1, 1, 1)), (2, 3, 1)))

    def test_weights_are_normalised(self):
        a = g.local_matrix((0, 0, 0), (0, 0, 0, 1), (1, 1, 1))
        b = g.local_matrix((2, 0, 0), (0, 0, 0, 1), (1, 1, 1))
        p, _ = g.skin_vertex([a, b], (0, 0, 0), (0, 0, 1), [(0, 0.3), (1, 0.3), (1, 0.0)])
        self.assertTrue(close(p, (1, 0, 0)))

    def test_no_influence_is_nan(self):
        p, n = g.skin_vertex([], (1, 2, 3), (0, 0, 1), [])
        self.assertTrue(all(math.isnan(v) for v in p + n))


if __name__ == "__main__":
    unittest.main()

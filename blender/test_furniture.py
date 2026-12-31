"""Run with python3 -m unittest blender.test_furniture outside Blender."""
from collections import Counter
from unittest import TestCase

from .furniture import cushion, drape, rounded_loft


class ProfileTest(TestCase):
    def check_mesh(self, shape):
        points = shape['vertices']
        for axis in zip(*points):
            self.assertEqual((min(axis), max(axis)), (-.5, .5))
        edges = Counter()
        volume = 0
        for i, j, k in shape['faces']:
            edges.update([(i, j), (j, k), (k, i)])
            a, b, c = points[i], points[j], points[k]
            cross = [(b[n-2]-a[n-2])*(c[n-1]-a[n-1]) -
                     (b[n-1]-a[n-1])*(c[n-2]-a[n-2]) for n in range(3)]
            self.assertGreater(sum(t*t for t in cross), 0)
            volume += sum(x*y for x, y in zip(a, cross))
        self.assertGreater(volume, 0)
        self.assertTrue(all(n == 1 and edges[j, i] == 1 for (i, j), n in edges.items()))

    def test_padded_panels(self):
        self.check_mesh(cushion())
        self.assertNotEqual(cushion(phase=1), cushion(phase=2))

    def test_hem(self):
        self.check_mesh(drape([(200, 85, 0), (10, 85, .1), (0, 70, .2), (0, 0, 1)], 520))

    def test_rounded_profiles(self):
        self.check_mesh(rounded_loft(90, 230, [(0, 4, 12), (1, 0, 16), (20, 0, 16)]))
        with self.assertRaises(ValueError):
            rounded_loft(30, 60, [(0, 0, 20), (8, 0, 15)])

"""Validation helpers for weather tool requests."""

import unittest

from python_tools.models import WeatherToolRequest, clamp_days, err_response


class TestWeatherToolRequest(unittest.TestCase):
    def test_valid_minimal(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "Shanghai",
                "useIpLocation": False,
                "days": 3,
                "includeLifestyleAdvice": True,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.locationQuery, "Shanghai")
        self.assertFalse(req.useIpLocation)
        self.assertEqual(req.days, 3)

    def test_strips_location_query(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "  Paris  ",
                "useIpLocation": False,
                "days": 1,
                "includeLifestyleAdvice": False,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.locationQuery, "Paris")

    def test_rejects_bad_types(self) -> None:
        self.assertIsNone(WeatherToolRequest.from_json([]))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": 1}))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": "x", "useIpLocation": "no"}))
        self.assertIsNone(WeatherToolRequest.from_json({"locationQuery": "x", "useIpLocation": False, "days": 1.5}))

    def test_integer_float_days(self) -> None:
        req = WeatherToolRequest.from_json(
            {
                "locationQuery": "Berlin",
                "useIpLocation": False,
                "days": 2.0,
                "includeLifestyleAdvice": True,
            }
        )
        self.assertIsNotNone(req)
        assert req is not None
        self.assertEqual(req.days, 2)


class TestClampDays(unittest.TestCase):
    def test_clamp(self) -> None:
        self.assertEqual(clamp_days(0), 1)
        self.assertEqual(clamp_days(100), 5)
        self.assertEqual(clamp_days(3), 3)


class TestErrResponse(unittest.TestCase):
    def test_shape(self) -> None:
        e = err_response("x", "y")
        self.assertFalse(e["ok"])
        self.assertEqual(e["error"]["code"], "x")
        self.assertEqual(e["error"]["message"], "y")


if __name__ == "__main__":
    unittest.main()

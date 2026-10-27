import json
import unittest
from unittest.mock import patch

from app.main import SearchRequest, parse_json_output, search, search_subreddits


class FakePost:
    def __init__(self, post_id: str, created_utc: float, score: int) -> None:
        self.id = post_id
        self.subreddit = type("Subreddit", (), {"display_name": "DemoSub"})()
        self.title = f"Post {post_id}"
        self.selftext = "A real user problem."
        self.permalink = f"/r/DemoSub/comments/{post_id}/"
        self.created_utc = created_utc
        self.score = score
        self.num_comments = 3
        self.author = "test_user"
        self.link_flair_text = None


class FakeSubredditDirectory:
    def __init__(self) -> None:
        self.calls: list[tuple] = []

    def search_by_name(self, query: str, include_nsfw: bool, exact: bool) -> list[object]:
        self.calls.append((query, include_nsfw, exact))
        return [
            type("SubredditResult", (), {
                "display_name": "DevOps",
            })(),
        ]


class FakeReddit:
    def __init__(self) -> None:
        self.calls: list[tuple] = []
        self.subreddit_names: list[str] = []
        self.subreddits = FakeSubredditDirectory()

    def subreddit(self, name: str) -> "FakeReddit":
        self.subreddit_names.append(name)
        return self

    def search(self, *_args, **_kwargs) -> list[FakePost]:
        self.calls.append(("search", *_args))
        return self.posts()

    def hot(self, limit: int) -> list[FakePost]:
        self.calls.append(("hot", limit))
        return self.posts()

    def new(self, limit: int) -> list[FakePost]:
        self.calls.append(("new", limit))
        return self.posts()

    def top(self, time_filter: str, limit: int) -> list[FakePost]:
        self.calls.append(("top", time_filter, limit))
        return self.posts()

    @staticmethod
    def posts() -> list[FakePost]:
        return [
            FakePost("older", 1_700_000_000, 50),
            FakePost("newer", 1_710_000_000, 1),
        ]


class ApiTests(unittest.TestCase):
    @patch("app.main.reddit_client", return_value=FakeReddit())
    def test_search_sorts_newest_first_when_requested(self, _client: object) -> None:
        result = search(
            SearchRequest(
                query="project idea",
                subreddits=["r/DemoSub"],
                sort="new",
            )
        )
        self.assertEqual([post["id"] for post in result["items"]], ["newer", "older"])
        self.assertEqual(result["items"][0]["subreddit"], "DemoSub")

    @patch("app.main.reddit_client")
    def test_empty_query_browses_broadly_without_keywords(self, reddit_client_mock: object) -> None:
        fake_reddit = FakeReddit()
        reddit_client_mock.return_value = fake_reddit
        result = search(
            SearchRequest(
                query="   ",
                subreddits=["DemoSub"],
                sort="top",
                period="week",
            )
        )
        self.assertEqual(fake_reddit.calls, [("top", "week", 25)])
        self.assertEqual(len(result["items"]), 2)

    @patch("app.main.reddit_client")
    def test_broad_newest_search_uses_new_listing(self, reddit_client_mock: object) -> None:
        fake_reddit = FakeReddit()
        reddit_client_mock.return_value = fake_reddit
        search(SearchRequest(subreddits=["DemoSub"], sort="new"))
        self.assertEqual(fake_reddit.calls, [("new", 25)])

    @patch("app.main.reddit_client")
    def test_all_reddit_scope_is_kept_as_one_global_listing(self, reddit_client_mock: object) -> None:
        fake_reddit = FakeReddit()
        reddit_client_mock.return_value = fake_reddit
        search(SearchRequest(query="parking", subreddits=["all", "SideProject"]))
        self.assertEqual(fake_reddit.subreddit_names, ["all"])
        self.assertEqual(fake_reddit.calls, [("search", "parking")])

    @patch("app.main.reddit_client")
    def test_subreddit_lookup_returns_safe_name_matches(self, reddit_client_mock: object) -> None:
        fake_reddit = FakeReddit()
        reddit_client_mock.return_value = fake_reddit
        result = search_subreddits("Dev")
        self.assertEqual(result["items"], [
            {"name": "DevOps"},
        ])
        self.assertEqual(fake_reddit.subreddits.calls, [("Dev", False, False)])

    @patch("app.main.reddit_client")
    def test_subreddit_lookup_rejects_a_whitespace_only_query(self, reddit_client_mock: object) -> None:
        with self.assertRaises(Exception) as error:
            search_subreddits("  ")
        self.assertEqual(getattr(error.exception, "status_code", None), 422)
        reddit_client_mock.assert_not_called()

    def test_parse_opencode_json_event_stream(self) -> None:
        response = {"summary": "Grounded summary", "clusters": []}
        stream = json.dumps(
            {"type": "text", "part": {"text": json.dumps(response)}}
        )
        self.assertEqual(parse_json_output(stream), response)

    def test_parse_plain_json(self) -> None:
        self.assertEqual(parse_json_output('{"summary":"ok"}'), {"summary": "ok"})


if __name__ == "__main__":
    unittest.main()

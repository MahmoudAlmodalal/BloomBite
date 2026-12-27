import pytest

from scripts.rehearse_restore import local_endpoint


@pytest.mark.parametrize(
    "published",
    ["0.0.0.0:55432", "[::]:55432", "127.0.0.1:5551\n0.0.0.0:5551", "", "example.org:5432"],
)
def test_refuse_nonlocal_database(published):
    with pytest.raises(ValueError):
        local_endpoint(published)


def test_discover_only_loopback_port():
    assert local_endpoint("127.0.0.1:55432\n") == 55432

from io import BytesIO

import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile

pytestmark = [pytest.mark.api, pytest.mark.django_db]
BASE = "/api/v1/operations/"


def image(name="cover.png"):
    output = BytesIO()
    Image.new("RGB", (40, 30), "navy").save(output, format="PNG")
    return SimpleUploadedFile(name, output.getvalue(), content_type="image/png")


def payload(kind):
    if kind == "articles":
        return {"title": "Editor article", "slug": "editor-article", "summary": "Summary",
                "content": "Content", "category": "buying_guide", "cover_image": image()}
    if kind == "videos":
        return {"title": "Editor video", "slug": "editor-video", "category": "education",
                "thumbnail": image(), "video": SimpleUploadedFile("clip.mp4", b"\x00\x00\x00\x18ftypisom" + b"\x00" * 20, content_type="video/mp4")}
    if kind == "faqs":
        return {"question": "Editor question", "answer": "Editor answer", "category": "general"}
    return {"title": "Editor banner", "image": image(), "target_path": "/cars"}


def is_visible(client, kind, item):
    if kind in {"articles", "videos"}:
        return client.get(f"/api/v1/content/{kind}/{item['slug']}/").status_code == 200
    if kind == "faqs":
        data = client.get("/api/v1/content/faqs/", {"q": "Editor question"}).data
        return item["id"] in [row["id"] for row in data["results"]]
    data = client.get(BASE + "public/").data
    return item["id"] in [row["id"] for row in data["banners"]]


@pytest.mark.parametrize("kind", ["articles", "videos", "faqs", "banners"])
def test_editor_draft_publish_edit_and_unpublish(api_client, staff_user, settings, tmp_path, kind):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(staff_user)
    created = api_client.post(BASE + kind + "/", payload(kind), format="multipart")
    assert created.status_code == 201, created.data
    item = created.data
    assert item["is_published"] is False
    if kind in {"articles", "videos"}:
        assert item["author"] == "تیم تحریریه آزادگذر"
    api_client.force_authenticate(user=None)
    assert not is_visible(api_client, kind, item)
    api_client.force_authenticate(staff_user)
    url = BASE + kind + f"/{item['id']}/"
    published = api_client.patch(url, {"is_published": True}, format="json")
    assert published.status_code == 200
    api_client.force_authenticate(user=None)
    assert is_visible(api_client, kind, item)
    api_client.force_authenticate(staff_user)
    field = "question" if kind == "faqs" else "title"
    edited = api_client.patch(url, {field: item[field] + " updated"}, format="json")
    assert edited.status_code == 200
    for file_field in ("cover_image", "thumbnail", "video", "image"):
        if file_field in item:
            assert edited.data[file_field] == item[file_field]
    unpublished = api_client.patch(url, {"is_published": False}, format="json")
    assert unpublished.status_code == 200
    api_client.force_authenticate(user=None)
    assert not is_visible(api_client, kind, item)


@pytest.mark.parametrize("kind", ["articles", "videos", "faqs", "banners"])
def test_editor_write_and_metadata_are_staff_only(api_client, buyer_user, kind):
    url = BASE + kind + "/"
    api_client.force_authenticate(buyer_user)
    assert api_client.options(url).status_code == 403
    assert api_client.post(url, {}, format="json").status_code == 403
    assert api_client.patch(url + "1/", {}, format="json").status_code == 403


def test_editor_rejects_invalid_video_and_image_without_saving(api_client, staff_user, settings, tmp_path):
    from apps.content.models import EducationalVideo
    from apps.operations.models import HomepageBanner
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(staff_user)
    data = payload("videos")
    data["video"] = SimpleUploadedFile("fake.mp4", b"not a video", content_type="video/mp4")
    assert api_client.post(BASE + "videos/", data, format="multipart").status_code == 400
    assert not EducationalVideo.objects.filter(slug="editor-video").exists()
    assert api_client.post(BASE + "banners/", {
        "title": "Broken", "target_path": "/cars",
        "image": SimpleUploadedFile("fake.png", b"not an image", content_type="image/png"),
    }, format="multipart").status_code == 400
    assert not HomepageBanner.objects.filter(title="Broken").exists()

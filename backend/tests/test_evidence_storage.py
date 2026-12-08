from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO

import boto3
from botocore.response import StreamingBody
from botocore.stub import ANY, Stubber

from app.services import evidence_storage
from app.services.evidence_storage import evidence_key, verified_content


def test_s3_conditional_publish_reuses_only_verified_bytes(monkeypatch, tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1", aws_access_key_id="stub", aws_secret_access_key="stub")
    monkeypatch.setattr(evidence_storage, "client", lambda *args, **kwargs: s3)
    storage = evidence_storage.S3EvidenceStorage("private-test")
    data = b"Original evidence"
    digest = sha256(data).hexdigest()
    key = evidence_key("workspace", digest)
    path = tmp_path / "test.txt"
    path.write_bytes(data)
    params = {
        "Bucket": "private-test", "Key": key, "Body": ANY, "ContentLength": len(data),
        "ContentType": "application/octet-stream", "IfNoneMatch": "*",
        "ChecksumSHA256": b64encode(bytes.fromhex(digest)).decode(),
    }
    with Stubber(s3) as stub:
        stub.add_response("put_object", {}, params)
        storage.publish(key, path, digest, len(data))
        stub.add_client_error("put_object", "PreconditionFailed", http_status_code=412, expected_params=params)
        stub.add_response(
            "get_object", {"Body": StreamingBody(BytesIO(data), len(data))}, {"Bucket": "private-test", "Key": key},
        )
        storage.publish(key, path, digest, len(data))
        stub.add_response(
            "list_objects_v2", {"Contents": [{"Key": key, "LastModified": datetime.now(timezone.utc)}]},
            {"Bucket": "private-test", "Prefix": "sha256/"},
        )
        assert [item.key for item in storage.objects()] == [key]
        stub.assert_no_pending_responses()


def test_integrity_checks_length_and_checksum():
    assert verified_content(BytesIO(b"a"), sha256(b"a").hexdigest(), 1)
    assert not verified_content(BytesIO(b"ab"), sha256(b"a").hexdigest(), 1)
    assert not verified_content(BytesIO(b"b"), sha256(b"a").hexdigest(), 1)

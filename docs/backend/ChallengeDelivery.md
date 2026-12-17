# Delivering account codes

Registration, password recovery and email changes queue messages in PostgreSQL. HTTP requests never wait for SMTP. Each recipient and purpose has one pending delivery. Resending replaces it. Codes expire after ten minutes and allow five failed attempts. Each address and purpose has a budget of five sends per hour.

Configure Django's SMTP backend and a verified sender. Set `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` and `DEFAULT_FROM_EMAIL` for both the server and worker. Both processes need the same database and `DJANGO_SECRET_KEY`. Pending messages use authenticated encryption with a key derived from that secret. Changing the key invalidates outstanding codes. Keep secrets and message contents out of logs. The in-memory email backend is for tests and delivers immediately after commit.

After applying migrations, schedule this command from the backend directory every five seconds.

```sh
uv run python manage.py deliver_challenges
```

Each invocation processes up to 100 due entries. Monitor nonzero exits, invocation frequency and the age of the oldest due entry. A delivery failure or worker crash releases the entry for retry after one minute. A crash after SMTP accepts a message may cause the same code to arrive twice. Only the latest valid code works, and only once. The worker discards expired messages. Before production, exercise registration and recovery through a controlled inbox and verify sender reputation and delivery latency.

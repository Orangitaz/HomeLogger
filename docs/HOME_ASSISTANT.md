# Home Assistant with HomeLogger

Everything here is optional. With nothing configured, HomeLogger behaves exactly as before.

## 1. HomeLogger reads from Home Assistant (Settings → Home Assistant)

1. In Home Assistant: your profile → **Security** → **Long-lived access tokens** → create one.
2. In HomeLogger on the server: Settings → Home Assistant. Enter the address (for example `http://homeassistant.local:8123`) and the token, press **Test connection**, then **Save**.
3. On any **place** (My Home) or **appliance / system**, use **Home Assistant → + Link** to attach sensors, switches, doors and so on. Their live values show on that page.

What it does and does not do:
- It only **reads** states. It never switches anything, and it never changes your maintenance history, tasks, costs or documents.
- The token is stored on the server (in `db.json`, which is inside your data folder and your backups, so protect backups like any secret). It is never sent back to the browser or the phone app, never written to logs or the audit trail, and is only sent to the address you saved.
- If Home Assistant is down, the card says so and the rest of the app works normally.
- The phone app does not talk to Home Assistant directly; set it up on the server. Links you make are synced to the phone.

## 2. Reminders through Home Assistant

Enter a **notify service** (for example `mobile_app_your_phone`, the part after `notify.`). Daily reminders, and **Send test** in the Reminders card, are also sent through it. ntfy and webhooks keep working alongside.

## 3. Home Assistant reads from HomeLogger

`GET /api/status` returns counts (overdue and due-soon tasks, warranties ending, documents expiring). Example sensor:

```yaml
rest:
  - resource: http://TRUENAS_IP:PORT/api/status
    scan_interval: 3600
    sensor:
      - name: HomeLogger overdue tasks
        value_template: "{{ value_json.overdue_tasks }}"
```
(If you set a password, add `authentication: basic`, `username: homelogger` and the password.)

## Notes
- Only `http` and `https` addresses are accepted. Redirects are not followed.
- Requests time out after 8 seconds; answers are cached for 5 seconds.
- API: `POST /api/ha/test`, `GET /api/ha/entities`, `GET /api/ha/states?ids=a,b`; `haEntities` on `locations` and `appliances`.

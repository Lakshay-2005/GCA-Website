#pragma once
// Copy this file to include/secrets.h and fill in real values. secrets.h is git-ignored.
//
// WARNING: anything compiled into the firmware can be extracted from the chip.
// Use a dedicated Wi-Fi network/password where possible, a ThingSpeak channel
// used only by this device, and rotate the write key if the device is lost.

#define WIFI_SSID "your-wifi-name"
#define WIFI_PASSWORD "your-wifi-password"

// ThingSpeak channel WRITE API key (Channel → API Keys → Write API Key).
// This is NOT the read key the backend uses, and NOT the channel ID.
#define THINGSPEAK_WRITE_API_KEY "REPLACE_WITH_WRITE_KEY"

// Local GSM fallback recipient in international format, e.g. "+91XXXXXXXXXX".
// Leave empty ("") to disable the SMS fallback entirely.
#define FALLBACK_SMS_NUMBER ""

// Bump whenever FALLBACK_SMS_NUMBER changes, so serial logs show which
// configuration a device is running (the number itself is never printed).
#define FALLBACK_CONFIG_VERSION 1

// Optional: backend the wearable pulls its config from (SMS number/message set on the website).
// https:// (BearSSL) or http://, e.g. "https://geriatric-care-backend.onrender.com". Can also be set in the GCA-Setup portal.
#define BACKEND_URL ""
// Must match DEVICE_CONFIG_KEY in backend/.env (at least 16 characters).
#define DEVICE_CONFIG_KEY ""
// Must match the device identifier registered on the website.
#define DEVICE_IDENTIFIER "GCA-DEMO-0001"

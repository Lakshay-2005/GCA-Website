# 01 Project Overview

## Project Name

Geriatric Care Assistant (GCA)

## Description

A privacy-first elderly monitoring platform that enables caregivers and family members to monitor elders using wearable-device telemetry, emergency alerts, notification escalation, and bilingual voice interaction while protecting user privacy.

The platform provides near-real-time health and device monitoring for the current hardware prototype, while critical application events such as alerts, acknowledgements, and escalation are designed for real-time software delivery.

## Team

- Prabhjot Singh (102303234)
- Lakshay Mittal (102303910)
- Anika Soni (102303912)
- Rajdeep Singh Arora (102313002)
- Ujjwal Kumar Azad (102317227)

## Tech Stack

### Frontend

- Responsive Web Application
- TypeScript
- React / Next.js
- Tailwind CSS

### Backend

- Node.js
- Express.js
- TypeScript
- REST API
- WebSocket / Real-Time Communication

### Database

- PostgreSQL
- Prisma

### Hardware / Wearable

- LoLin NodeMCU V3 (ESP8266MOD)
- MPU6500 6-Axis IMU
- MAX30100 / MAX30102 Pulse Oximeter
- SIM900A GSM Module
- Piezoelectric Buzzer
- Push Button
- 18650 Li-ion Battery
- DC-DC Converter

### IoT / Telemetry

- ThingSpeak
- Wi-Fi
- ThingSpeak REST API

### Embedded Development

- Arduino IDE
- Embedded C/C++

### Voice

- English + Hindi Voice Interaction
- Speech-to-Speech Voice Processing
- Exact voice technology/provider defined by the algorithm/voice implementation

### Communication

- ESP8266 → ThingSpeak through Wi-Fi
- ESP8266 → SIM900A through serial communication
- Frontend → Backend through REST API
- Backend → Frontend through WebSocket / real-time events

## Current Status

🟡 Architecture Finalization & Software Implementation Preparation

The initial hardware prototype has been developed and tested.

The software architecture, UI/UX specifications, alert/notification architecture, voice architecture, hardware integration architecture, and security architecture have been documented.

The remaining work is to finalize the algorithm integration contract and begin implementation of the GCA web application and backend.

## Version

v1.0
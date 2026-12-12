"""WhatsApp Web Linked Devices (QR / Pairing Code) & RCE Notification Router."""

import os
from typing import Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.state import EVIDENCIAS_DIR
from scripts.whatsapp_service import (
    connect_whatsapp,
    disconnect_whatsapp,
    get_wa_state,
    send_whatsapp_message,
)

router = APIRouter()


class WhatsAppConnectReq(BaseModel):
    mode: str = "qr"  # "qr" | "code"
    phone_number: str = ""


class WhatsAppSendReq(BaseModel):
    phone: str
    message: str
    screenshot_file: Optional[str] = None


@router.get("/api/whatsapp/status")
def whatsapp_status():
    return get_wa_state()


@router.post("/api/whatsapp/connect")
def whatsapp_connect(req: WhatsAppConnectReq):
    try:
        return connect_whatsapp(mode=req.mode, phone_number=req.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/api/whatsapp/send")
def whatsapp_send(req: WhatsAppSendReq):
    img_path = None
    if req.screenshot_file:
        safe_name = os.path.basename(req.screenshot_file)
        candidate = os.path.join(EVIDENCIAS_DIR, safe_name)
        if os.path.exists(candidate):
            img_path = candidate
    try:
        return send_whatsapp_message(phone=req.phone, text=req.message, image_path=img_path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/api/whatsapp/disconnect")
def whatsapp_disconnect():
    try:
        return disconnect_whatsapp()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

from fastapi import FastAPI, APIRouter, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone
import base64
from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
import json
import io
from PIL import Image
import pandas as pd
from io import BytesIO

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# LLM API Key
EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY', '')

# Define Models for Sheet-style data
class InvoiceLineItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    invoiceId: str  # Reference to the invoice
    sNo: int
    supplierName: str
    supplierAddress: Optional[str] = None
    supplierState: Optional[str] = None
    gstin: Optional[str] = None
    natureOfPurchase: Optional[str] = "GOODS"
    billNo: str
    billDate: str
    hsn: Optional[str] = None
    description: str
    quantity: float
    unit: Optional[str] = None
    taxRate: Optional[str] = None
    rate: float
    taxableAmount: float
    igst: float = 0.0
    cgst: float = 0.0
    sgst: float = 0.0
    totalAmount: float
    createdAt: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    billImageBase64: Optional[str] = None  # Store the bill image

class InvoiceLineItemUpdate(BaseModel):
    supplierName: Optional[str] = None
    supplierAddress: Optional[str] = None
    supplierState: Optional[str] = None
    gstin: Optional[str] = None
    natureOfPurchase: Optional[str] = None
    billNo: Optional[str] = None
    billDate: Optional[str] = None
    hsn: Optional[str] = None
    description: Optional[str] = None
    quantity: Optional[float] = None
    unit: Optional[str] = None
    taxRate: Optional[str] = None
    rate: Optional[float] = None
    taxableAmount: Optional[float] = None
    igst: Optional[float] = None
    cgst: Optional[float] = None
    sgst: Optional[float] = None
    totalAmount: Optional[float] = None

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "AI Invoice Extraction API"}

@api_router.post("/invoices/extract")
async def extract_invoice(file: UploadFile = File(...)):
    """Extract invoice data from uploaded image using AI"""
    try:
        # Validate file type
        allowed_types = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
        if file.content_type not in allowed_types:
            raise HTTPException(status_code=400, detail=f"Unsupported file type. Allowed: {', '.join(allowed_types)}")
        
        # Read and validate file
        file_bytes = await file.read()
        if len(file_bytes) > 10 * 1024 * 1024:  # 10MB limit
            raise HTTPException(status_code=400, detail="File size exceeds 10MB limit")
        
        # Convert to base64
        try:
            # Open image with PIL to validate and potentially convert
            img = Image.open(io.BytesIO(file_bytes))
            
            # Convert RGBA to RGB if needed
            if img.mode == 'RGBA':
                rgb_img = Image.new('RGB', img.size, (255, 255, 255))
                rgb_img.paste(img, mask=img.split()[3])
                img = rgb_img
            elif img.mode not in ['RGB', 'L']:
                img = img.convert('RGB')
            
            # Save to bytes
            buffer = io.BytesIO()
            img.save(buffer, format='JPEG', quality=85)
            file_bytes = buffer.getvalue()
            
            base64_image = base64.b64encode(file_bytes).decode('utf-8')
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid image file: {str(e)}")
        
        # Initialize LLM Chat
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"invoice-extract-{uuid.uuid4()}",
            system_message="""You are an expert invoice data extraction assistant. 
            Extract all relevant information from the invoice image with high accuracy.
            
            CRITICAL: You MUST return ONLY valid JSON with no additional text, markdown, or code blocks.
            Use proper JSON formatting with double quotes for all strings.
            Never use single quotes or trailing commas."""
        ).with_model("openai", "gpt-4o-mini")
        
        # Prepare extraction prompt
        extraction_prompt = """Extract invoice data and return ONLY valid JSON (no markdown, no comments):

{
  "supplierName": "string",
  "supplierAddress": "string or null",
  "supplierState": "string or null",
  "gstin": "string or null",
  "billNo": "string",
  "billDate": "DD/MM/YYYY format",
  "natureOfPurchase": "GOODS or SERVICES",
  "items": [
    {
      "hsn": "string or null",
      "description": "string",
      "quantity": 1.0,
      "unit": "string or null",
      "taxRate": "18% or 12% etc",
      "rate": 100.0,
      "taxableAmount": 100.0,
      "igst": 0.0,
      "cgst": 0.0,
      "sgst": 0.0,
      "totalAmount": 100.0
    }
  ]
}

CRITICAL RULES:
1. Return ONLY valid JSON - no markdown code blocks
2. Use null for missing values, not empty strings in optional fields
3. All numbers must be numeric type (not strings)
4. Include ALL line items from the invoice
5. Ensure proper JSON formatting with double quotes
6. No trailing commas
7. Tax rate as string with % symbol"""
        
        # Create image content
        image_content = ImageContent(image_base64=base64_image)
        
        # Send message to LLM
        user_message = UserMessage(
            text=extraction_prompt,
            file_contents=[image_content]
        )
        
        response = await chat.send_message(user_message)
        
        # Parse response
        try:
            # Clean the response - remove markdown code blocks if present
            response_text = response.strip()
            
            # Remove markdown code blocks
            if '```' in response_text:
                # Extract content between code blocks
                if '```json' in response_text:
                    response_text = response_text.split('```json')[1].split('```')[0]
                elif '```' in response_text:
                    response_text = response_text.split('```')[1].split('```')[0]
            
            # Remove any leading/trailing whitespace
            response_text = response_text.strip()
            
            # Remove any comments (single line // or multi-line /* */)
            import re
            response_text = re.sub(r'//.*?$', '', response_text, flags=re.MULTILINE)
            response_text = re.sub(r'/\*.*?\*/', '', response_text, flags=re.DOTALL)
            
            # Try to parse JSON
            try:
                invoice_data = json.loads(response_text)
            except json.JSONDecodeError as je:
                # Log the problematic JSON for debugging
                logging.error(f"Invalid JSON received. Error: {je}")
                logging.error(f"Problematic JSON (first 500 chars): {response_text[:500]}")
                raise HTTPException(
                    status_code=500, 
                    detail=f"AI returned invalid JSON. Please try uploading the image again. Error: {str(je)}"
                )
            
            # Create invoice ID
            invoice_id = str(uuid.uuid4())
            
            # Create line items with full invoice context
            line_items = []
            for idx, item in enumerate(invoice_data.get('items', []), 1):
                line_item = InvoiceLineItem(
                    invoiceId=invoice_id,
                    sNo=idx,
                    supplierName=invoice_data.get('supplierName', 'Unknown'),
                    supplierAddress=invoice_data.get('supplierAddress'),
                    supplierState=invoice_data.get('supplierState'),
                    gstin=invoice_data.get('gstin'),
                    natureOfPurchase=invoice_data.get('natureOfPurchase', 'GOODS'),
                    billNo=invoice_data.get('billNo', 'N/A'),
                    billDate=invoice_data.get('billDate', datetime.now(timezone.utc).strftime('%d/%m/%Y')),
                    hsn=item.get('hsn'),
                    description=item.get('description', ''),
                    quantity=float(item.get('quantity', 0.0)),
                    unit=item.get('unit'),
                    taxRate=item.get('taxRate'),
                    rate=float(item.get('rate', 0.0)),
                    taxableAmount=float(item.get('taxableAmount', 0.0)),
                    igst=float(item.get('igst', 0.0)),
                    cgst=float(item.get('cgst', 0.0)),
                    sgst=float(item.get('sgst', 0.0)),
                    totalAmount=float(item.get('totalAmount', 0.0)),
                    billImageBase64=base64_image
                )
                line_items.append(line_item)
            
            # Save all line items to database
            for item in line_items:
                doc = item.model_dump()
                _ = await db.invoice_line_items.insert_one(doc)
            
            return {
                "success": True,
                "data": {
                    "invoiceId": invoice_id,
                    "lineItems": [item.model_dump() for item in line_items],
                    "count": len(line_items)
                }
            }
            
        except Exception as parse_error:
            logging.error(f"Parsing error: {parse_error}")
            raise HTTPException(status_code=500, detail=f"Failed to parse invoice data: {str(parse_error)}")
        except Exception as e:
            logging.error(f"Data processing error: {e}")
            raise HTTPException(status_code=500, detail=f"Failed to process extracted data: {str(e)}")
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Extraction error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to extract invoice: {str(e)}")

@api_router.get("/line-items")
async def get_all_line_items():
    """Get all invoice line items (sheet-style data)"""
    line_items = await db.invoice_line_items.find({}, {"_id": 0, "billImageBase64": 0}).sort("createdAt", -1).to_list(1000)
    return {"success": True, "data": line_items, "count": len(line_items)}

@api_router.get("/line-items/{item_id}")
async def get_line_item(item_id: str):
    """Get a specific line item by ID"""
    item = await db.invoice_line_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Line item not found")
    return {"success": True, "data": item}

@api_router.put("/line-items/{item_id}")
async def update_line_item(item_id: str, update_data: InvoiceLineItemUpdate):
    """Update a line item"""
    # Get existing item
    existing = await db.invoice_line_items.find_one({"id": item_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Line item not found")
    
    # Update only provided fields
    update_dict = {k: v for k, v in update_data.model_dump().items() if v is not None}
    
    if update_dict:
        await db.invoice_line_items.update_one({"id": item_id}, {"$set": update_dict})
    
    # Get updated item
    updated_item = await db.invoice_line_items.find_one({"id": item_id}, {"_id": 0, "billImageBase64": 0})
    return {"success": True, "data": updated_item}

@api_router.delete("/line-items/{item_id}")
async def delete_line_item(item_id: str):
    """Delete a line item"""
    result = await db.invoice_line_items.delete_one({"id": item_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Line item not found")
    return {"success": True, "message": "Line item deleted successfully"}

@api_router.delete("/line-items")
async def delete_all_line_items():
    """Delete all line items"""
    result = await db.invoice_line_items.delete_many({})
    return {"success": True, "message": f"Deleted {result.deleted_count} line items"}

@api_router.get("/line-items/{item_id}/bill-image")
async def get_bill_image(item_id: str):
    """Get the bill image for a line item"""
    item = await db.invoice_line_items.find_one({"id": item_id}, {"_id": 0, "billImageBase64": 1})
    if not item or not item.get('billImageBase64'):
        raise HTTPException(status_code=404, detail="Bill image not found")
    
    return {"success": True, "data": {"billImageBase64": item['billImageBase64']}}

@api_router.get("/export/xlsx")
async def export_xlsx():
    """Export all line items to XLSX"""
    line_items = await db.invoice_line_items.find({}, {"_id": 0, "id": 0, "invoiceId": 0, "billImageBase64": 0}).sort("createdAt", -1).to_list(1000)
    
    if not line_items:
        raise HTTPException(status_code=404, detail="No data to export")
    
    # Create DataFrame
    df = pd.DataFrame(line_items)
    
    # Reorder columns to match required format
    column_order = [
        'sNo', 'supplierName', 'supplierAddress', 'supplierState', 'gstin',
        'natureOfPurchase', 'billNo', 'billDate', 'hsn', 'description',
        'quantity', 'unit', 'taxRate', 'rate', 'taxableAmount',
        'igst', 'cgst', 'sgst', 'totalAmount'
    ]
    
    # Rename columns to match header format
    df = df.rename(columns={
        'sNo': 'S/No.',
        'supplierName': 'Name of Supplier',
        'supplierAddress': 'Address',
        'supplierState': 'State',
        'gstin': 'GSTN No.',
        'natureOfPurchase': 'Nature of Purchase',
        'billNo': 'Bill No.',
        'billDate': 'Bill Date',
        'hsn': 'HSN',
        'description': 'Description',
        'quantity': 'Qty',
        'unit': 'MOU',
        'taxRate': 'Tax Rate',
        'rate': 'Rate',
        'taxableAmount': 'Taxable Amt',
        'igst': 'IGST',
        'cgst': 'CGST',
        'sgst': 'SGST',
        'totalAmount': 'Total (Taxable Amt+IGST+CGST+SGST)'
    })
    
    # Reorder columns
    available_columns = [col for col in [
        'S/No.', 'Name of Supplier', 'Address', 'State', 'GSTN No.',
        'Nature of Purchase', 'Bill No.', 'Bill Date', 'HSN', 'Description',
        'Qty', 'MOU', 'Tax Rate', 'Rate', 'Taxable Amt',
        'IGST', 'CGST', 'SGST', 'Total (Taxable Amt+IGST+CGST+SGST)'
    ] if col in df.columns]
    
    df = df[available_columns]
    
    # Create Excel file in memory
    output = BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Invoice Data')
    output.seek(0)
    
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=invoice_data_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"}
    )

@api_router.get("/export/csv")
async def export_csv():
    """Export all line items to CSV"""
    line_items = await db.invoice_line_items.find({}, {"_id": 0, "id": 0, "invoiceId": 0, "billImageBase64": 0}).sort("createdAt", -1).to_list(1000)
    
    if not line_items:
        raise HTTPException(status_code=404, detail="No data to export")
    
    # Create DataFrame
    df = pd.DataFrame(line_items)
    
    # Rename columns
    df = df.rename(columns={
        'sNo': 'S/No.',
        'supplierName': 'Name of Supplier',
        'supplierAddress': 'Address',
        'supplierState': 'State',
        'gstin': 'GSTN No.',
        'natureOfPurchase': 'Nature of Purchase',
        'billNo': 'Bill No.',
        'billDate': 'Bill Date',
        'hsn': 'HSN',
        'description': 'Description',
        'quantity': 'Qty',
        'unit': 'MOU',
        'taxRate': 'Tax Rate',
        'rate': 'Rate',
        'taxableAmount': 'Taxable Amt',
        'igst': 'IGST',
        'cgst': 'CGST',
        'sgst': 'SGST',
        'totalAmount': 'Total (Taxable Amt+IGST+CGST+SGST)'
    })
    
    # Reorder columns
    available_columns = [col for col in [
        'S/No.', 'Name of Supplier', 'Address', 'State', 'GSTN No.',
        'Nature of Purchase', 'Bill No.', 'Bill Date', 'HSN', 'Description',
        'Qty', 'MOU', 'Tax Rate', 'Rate', 'Taxable Amt',
        'IGST', 'CGST', 'SGST', 'Total (Taxable Amt+IGST+CGST+SGST)'
    ] if col in df.columns]
    
    df = df[available_columns]
    
    # Create CSV in memory
    output = BytesIO()
    df.to_csv(output, index=False)
    output.seek(0)
    
    return StreamingResponse(
        output,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=invoice_data_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"}
    )

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
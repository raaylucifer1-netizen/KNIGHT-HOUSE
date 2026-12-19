from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

Unit = Literal["kg", "box", "piece", "litre"]
TxnType = Literal["IN", "OUT", "DAMAGE", "ADJUSTMENT", "TRANSFER_OUT", "TRANSFER_IN", "SALE", "RETURN"]
LocationType = Literal["warehouse", "store"]
PaymentMode = Literal["CASH", "UPI", "CARD", "SPLIT"]
RefundMode = Literal["CASH", "UPI", "CARD", "EXCHANGE"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CategoryCreate(Strict):
    name: str = Field(min_length=1, max_length=100)


class MaterialCreate(Strict):
    sku_code: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    category: str = Field(min_length=1, max_length=100)
    unit: Unit
    min_stock_alert: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    barcode: str | None = Field(None, max_length=64)
    brand: str | None = Field(None, max_length=100)
    cost_price: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    mrp: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    selling_price: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    gst_rate: Decimal = Field(Decimal("0"), ge=0, le=100, max_digits=5, decimal_places=2)
    hsn_code: str | None = Field(None, max_length=20)


class MaterialUpdate(Strict):
    # sku_code and unit are immutable: changing them would rewrite ledger meaning
    name: str | None = Field(None, min_length=1, max_length=200)
    category: str | None = Field(None, min_length=1, max_length=100)
    min_stock_alert: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    barcode: str | None = Field(None, max_length=64)
    brand: str | None = Field(None, max_length=100)
    cost_price: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    mrp: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    selling_price: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    gst_rate: Decimal | None = Field(None, ge=0, le=100, max_digits=5, decimal_places=2)
    hsn_code: str | None = Field(None, max_length=20)


class StockTxnCreate(Strict):
    client_txn_id: UUID
    warehouse_id: UUID
    material_id: UUID
    txn_type: TxnType
    quantity: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    party_name: str | None = Field(None, max_length=200)
    vehicle_no: str | None = Field(None, max_length=32)
    challan_no: str | None = Field(None, max_length=64)
    remarks: str | None = Field(None, max_length=500)
    unit_cost: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)

    @model_validator(mode="after")
    def rules(self):
        if self.txn_type != "ADJUSTMENT" and self.quantity <= 0:
            raise ValueError("quantity must be greater than 0")
        if self.txn_type == "ADJUSTMENT" and not self.remarks:
            raise ValueError("remarks are mandatory for ADJUSTMENT")
        return self


class StockResponse(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    material_id: UUID
    sku_code: str
    name: str
    category: str
    unit: Unit
    barcode: str | None = None
    brand: str | None = None
    cost_price: float | None = None
    mrp: float | None = None
    selling_price: float | None = None
    available_qty: float
    min_stock_alert: float
    is_low_stock: bool
    last_updated: datetime


class LocationCreate(Strict):
    name: str = Field(min_length=1, max_length=120)
    location: str = Field(min_length=1, max_length=200)
    location_type: LocationType = "store"


class TransferCreate(Strict):
    from_warehouse_id: UUID
    to_warehouse_id: UUID
    material_id: UUID
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    challan_no: str | None = Field(None, max_length=64)
    remarks: str | None = Field(None, max_length=500)
    unit_cost: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)

    @model_validator(mode="after")
    def distinct_locations(self):
        if self.from_warehouse_id == self.to_warehouse_id:
            raise ValueError("Source and destination must be different")
        return self


class TransferReceiveInput(Strict):
    received_qty: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    damaged_qty: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    remarks: str | None = Field(None, max_length=500)


class TransferCancelInput(Strict):
    action: Literal["CANCEL", "REJECT"] = "CANCEL"
    reason: str = Field(min_length=1, max_length=500)


class PaymentSplit(Strict):
    mode: Literal["CASH", "UPI", "CARD"]
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class SaleItemInput(Strict):
    material_id: UUID
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    unit_price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class SaleCreate(Strict):
    warehouse_id: UUID
    client_txn_id: UUID | None = None
    customer_name: str | None = Field(None, max_length=120)
    customer_phone: str | None = Field(None, max_length=20)
    payment_mode: PaymentMode = "UPI"
    payment_splits: list[PaymentSplit] = Field(default_factory=list)
    cash_tendered: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    discount: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    extra_charges: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    items: list[SaleItemInput] = Field(min_length=1)


class ReturnItemInput(Strict):
    sales_item_id: UUID
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class SaleReturnCreate(Strict):
    return_type: Literal["RETURN", "EXCHANGE"] = "RETURN"
    refund_mode: RefundMode = "CASH"
    reason: str = Field(min_length=1, max_length=500)
    items: list[ReturnItemInput] = Field(min_length=1)
    exchange_items: list[SaleItemInput] = Field(default_factory=list)
    exchange_payment_mode: PaymentMode = "CASH"
    exchange_payment_splits: list[PaymentSplit] = Field(default_factory=list)
    exchange_cash_tendered: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    exchange_discount: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)


class SaleCancelInput(Strict):
    reason: str = Field(min_length=1, max_length=500)


StoreRole = Literal["owner", "admin", "manager", "cashier", "inventory_staff", "supervisor", "gate"]
DynamicFieldType = Literal["text", "number", "date", "select", "boolean"]
StoreStatus = Literal["ACTIVE", "INACTIVE", "SETUP"]


class StaffCreate(Strict):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)
    role: StoreRole
    warehouse_id: UUID | None = None

    @model_validator(mode="after")
    def require_warehouse(self):
        if self.role not in ("owner", "admin") and not self.warehouse_id:
            raise ValueError("warehouse_id is required for store-scoped roles")
        return self


class StaffUpdate(Strict):
    role: StoreRole | None = None
    warehouse_id: UUID | None = None


class DynamicFieldDef(Strict):
    key: str = Field(min_length=1, max_length=60, pattern=r"^[a-z][a-z0-9_]*$")
    label: str = Field(min_length=1, max_length=80)
    type: DynamicFieldType = "text"
    required: bool = False
    enabled: bool = True
    options: list[str] = Field(default_factory=list)


class BusinessCategoryCreate(Strict):
    name: str = Field(min_length=2, max_length=80)
    description: str | None = Field(None, max_length=240)
    default_fields: list[DynamicFieldDef] = Field(default_factory=list)
    default_preferences: dict = Field(default_factory=dict)


class BusinessCategoryUpdate(Strict):
    name: str | None = Field(None, min_length=2, max_length=80)
    description: str | None = Field(None, max_length=240)
    default_fields: list[DynamicFieldDef] | None = None
    default_preferences: dict | None = None
    is_active: bool | None = None


class StoreRegisterInput(Strict):
    business_name: str = Field(min_length=2, max_length=120)
    owner_name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6, max_length=128)
    phone: str = Field(min_length=7, max_length=20)
    business_category_id: UUID
    store_address: str = Field(min_length=5, max_length=300)
    gstin: str | None = Field(None, max_length=20)
    logo_data_url: str | None = None


class StoreCreateInput(Strict):
    name: str = Field(min_length=2, max_length=120)
    location: str = Field(min_length=4, max_length=300)
    business_category_id: UUID
    phone: str | None = Field(None, max_length=20)
    email: str | None = Field(None, max_length=200)
    gstin: str | None = Field(None, max_length=20)
    status: StoreStatus = "SETUP"


class StoreUpdateInput(Strict):
    name: str | None = Field(None, min_length=2, max_length=120)
    location: str | None = Field(None, min_length=4, max_length=300)
    business_category_id: UUID | None = None
    phone: str | None = Field(None, max_length=20)
    email: str | None = Field(None, max_length=200)
    gstin: str | None = Field(None, max_length=20)
    status: StoreStatus | None = None
    currency_code: str | None = Field(None, min_length=3, max_length=6)
    currency_symbol: str | None = Field(None, min_length=1, max_length=4)
    tax_enabled: bool | None = None
    tax_inclusive: bool | None = None
    default_gst_rate: Decimal | None = Field(None, ge=0, le=100, max_digits=5, decimal_places=2)
    gst_number: str | None = Field(None, max_length=20)
    invoice_prefix: str | None = Field(None, min_length=1, max_length=10, pattern=r"^[A-Za-z0-9-]+$")
    invoice_footer: str | None = Field(None, max_length=300)
    show_gst_on_receipt: bool | None = None
    show_logo_on_receipt: bool | None = None
    auto_print_receipt: bool | None = None
    preferences: dict | None = None


class StoreConfigUpdateInput(Strict):
    business_category_id: UUID | None = None
    business_fields: list[DynamicFieldDef]
    preferences: dict | None = None
    apply_category_template: bool = False


class StoreLogoInput(Strict):
    logo_data_url: str | None = Field(None, max_length=750_000)


class OwnerSignup(Strict):
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6, max_length=128)
    business_name: str = Field(min_length=1, max_length=120)
    location: str = Field(min_length=1, max_length=200)


class InviteCreate(Strict):
    role: Literal["gate", "supervisor", "manager", "cashier", "admin", "inventory_staff"]
    warehouse_id: UUID | None = None


class InviteAccept(Strict):
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6, max_length=128)


class ShiftCreate(Strict):
    name: str = Field(min_length=1, max_length=80)
    start_time: str = Field(pattern=r"^\d{2}:\d{2}(:\d{2})?$")
    end_time: str = Field(pattern=r"^\d{2}:\d{2}(:\d{2})?$")
    warehouse_id: UUID | None = None


class AttendanceMark(Strict):
    user_id: UUID
    work_date: date
    status: Literal["PRESENT", "HALF_DAY", "ABSENT", "LEAVE"]
    shift_id: UUID | None = None
    notes: str | None = Field(None, max_length=300)


class PayrollConfigUpdate(Strict):
    shift_id: UUID | None = None
    monthly_salary: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    working_days_per_month: int = Field(26, ge=1, le=31)


class SalaryPayInput(Strict):
    user_id: UUID
    month_key: str = Field(pattern=r"^\d{4}-\d{2}$")
    bonus: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    deductions: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)


class ShiftAssignInput(Strict):
    user_id: UUID
    shift_id: UUID | None = None


class WillingToggleInput(Strict):
    willing_to_swap: bool


class ShiftRequestCreate(Strict):
    work_date: date
    to_shift_id: UUID
    reason: str | None = Field(None, max_length=300)


class ShiftRequestResolve(Strict):
    action: Literal["APPROVE", "REJECT"]
    replacement_user_id: UUID | None = None
    auto_assign: bool = False


class ShelfCreate(Strict):
    warehouse_id: UUID
    shelf_code: str = Field(min_length=1, max_length=64)
    zone: str | None = Field(None, max_length=64)
    rack: str | None = Field(None, max_length=64)
    description: str | None = Field(None, max_length=200)


class LabelGenerateInput(Strict):
    material_id: UUID
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    batch_count: int = Field(1, ge=1, le=50)
    hsn_code: str | None = Field(None, max_length=20)
    unit_price: Decimal | None = Field(None, ge=0, max_digits=12, decimal_places=2)
    sender_name: str | None = Field(None, max_length=120)
    receiver_name: str | None = Field(None, max_length=120)
    destination: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=300)


class DecodeInput(Strict):
    code: str = Field(min_length=1, max_length=2000)


class GateEntryInput(Strict):
    serial_no: str = Field(min_length=1, max_length=80)
    warehouse_id: UUID
    material_id: UUID
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    damaged_qty: Decimal = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    gate_action: Literal["IN", "OUT", "DAMAGE"] = "IN"
    remarks: str | None = Field(None, max_length=300)


class InspectBoxInput(Strict):
    action: Literal["APPROVE", "REJECT", "DAMAGE"]
    remarks: str | None = Field(None, max_length=300)


class PutawayInput(Strict):
    serial_no: str = Field(min_length=1, max_length=80)
    shelf_code: str = Field(min_length=1, max_length=80)


class LedgerFilter(BaseModel):
    warehouse_id: UUID | None = None
    material_id: UUID | None = None
    txn_type: TxnType | None = None
    start_date: date | None = None
    end_date: date | None = None
    mine: bool = False
    page: int = Field(1, ge=1)
    page_size: int = Field(25, ge=1, le=100)

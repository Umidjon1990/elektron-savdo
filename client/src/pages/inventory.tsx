import { Money } from '@shared/finance';
import { financialFetch } from '@/lib/financial-fetch';
import { validateCampaign } from "@shared/pricing";
import { ProductImage } from "@/components/product-image";
import { ProductPrice } from "@/components/product-price";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { useProducts } from "@/lib/product-context";
import { getAuthHeaders, useAuth } from "@/lib/auth-context";
import { costSourceLabels, formatUsd, formatUzs, summarizeInventory, usdCostInUzs, valueInventoryProduct } from "@shared/inventory-valuation";
import { FileSpreadsheet } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Plus, Filter, MoreHorizontal, ScanBarcode, ArrowRight, Check, X, RotateCcw, PackagePlus, ScanText, Upload, Image as ImageIcon, Loader2, Youtube, Trash2, ChevronUp, ChevronDown, GripVertical, Printer, Truck, DollarSign, CreditCard, Banknote, ArrowUpDown } from "lucide-react";
import BarcodePrintDialog from "@/components/barcode-print";
import { ScannerOverlay } from "@/components/pos/scanner-overlay";
import { KNOWN_BOOKS_DB } from "@/data/mock-external-books";
import { useUpload } from "@/hooks/use-upload";
import type { Category } from "@shared/schema";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Product } from "@/data/mock-products";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export default function Inventory() {
  const { products: contextProducts, isOffline, addProduct, updateStock, updateProduct, deleteProduct, refreshProducts } = useProducts();
  const { token, tenant } = useAuth();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const reportQuery = useQuery<{
    products: Product[];
    totals: ReturnType<typeof summarizeInventory>;
    generatedAt: string;
    version: string;
    policy: string;
  }>({
    queryKey: ["products", "inventory-report", tenant?.id],
    queryFn: async () => {
      const response = await fetch("/api/inventory/report", { headers: getAuthHeaders(), cache: "no-store" });
      if (!response.ok) throw new Error("Ombor hisobini olishda xatolik");
      return response.json();
    },
    enabled: !!token && !!tenant?.id && !isOffline,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
  });
  const {data:supplierDebtSummary}=useQuery<any>({queryKey:['supplier-summary'],queryFn:async()=>{const res=await fetch('/api/supplier-summary',{headers:getAuthHeaders()});if(!res.ok)throw new Error('Qarz hisobi olinmadi');return res.json();},enabled:!!token&&!isOffline});
  const report = !isOffline ? reportQuery.data : undefined;
  const products = report?.products ?? contextProducts;
  const valuation = useMemo(() => report?.totals ?? summarizeInventory(products), [report, products]);
  const costCell = (product: Product) => {
    const v = valueInventoryProduct(product);
    return <div title={costSourceLabels[v.source]}>
      <span className={v.unitUsd === null ? "text-amber-700" : "font-medium text-blue-700"}>
        {v.unitUsd === null ? (v.source === "uzs" ? "Kirim UZSda" : "Aniqlanmagan") : `${formatUsd(v.unitUsd)} $`}
      </span>
      <div className="text-xs text-slate-600" title="Kirimda saqlangan so'm tannarxi">
        {v.unitCostUzs === null ? "So'm tannarxi aniqlanmagan" : `${formatUzs(v.unitCostUzs)} so'm`}
      </div>
      {v.source === "historical_rate" && <div className="text-[10px] text-amber-700">Saqlangan kursdan</div>}
    </div>;
  };
  
  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ["/api/categories"],
    queryFn: async () => {
      const res = await fetch("/api/categories");
      if (!res.ok) throw new Error("Failed to fetch categories");
      return res.json();
    },
  });

  const { data: suppliersList = [] } = useQuery<any[]>({
    queryKey: ["suppliers"],
    queryFn: async () => {
      const res = await fetch("/api/suppliers", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!token,
  });

  const { data: tenantSettings } = useQuery<any>({
    queryKey: ["tenant-settings"],
    queryFn: async () => {
      const res = await fetch("/api/tenant-settings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!token,
    staleTime: 5 * 60 * 1000,
  });

  const productFields = tenantSettings?.productFields || [
    { key: "name", label: "Tovar nomi", required: true },
    { key: "description", label: "Tavsif", required: false },
  ];

  const formVisibility: Record<string, boolean> = {
    costPrice: true, price: true, barcodePrice: true, wholesalePrice: true,
    description: true, videoUrl: true, isNew: true, category: true, author: true, supplier: true,
    ...(tenantSettings?.productFormVisibility || {}),
  };
  const isFieldVisible = (key: string) => formVisibility[key] !== false;
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  
  // Scanner States
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerMode, setScannerMode] = useState<"barcode" | "text">("barcode");
  const [scanningField, setScanningField] = useState<"barcode" | "name" | "author">("barcode");

  const [step, setStep] = useState<1 | 2>(1); // 1: Scan/Enter ISBN, 2: Details
  const { toast } = useToast();

  const [restockProductState, setRestockProductState] = useState<Product | null>(null);
  const [restockAmount, setRestockAmount] = useState<string>("10");
  const [restockData, setRestockData] = useState({
    supplier: "",
    supplierPaymentMethod: "naqd",
    supplierCurrency: "uzs",
    supplierCurrencyRate: "",
    supplierOriginalPrice: "",
    costPrice: "",
    price: "",
  });

  const restockProduct = restockProductState;
  const setRestockProduct = (product: Product | null) => {
    setRestockProductState(product);
    if (product) {
      setRestockAmount("10");
      setRestockData({
        supplier: (product as any).supplier || "",
        supplierPaymentMethod: (product as any).supplierPaymentMethod || "naqd",
        supplierCurrency: (product as any).supplierCurrency || "uzs",
        supplierCurrencyRate: ((product as any).supplierCurrencyRate || "").toString(),
        supplierOriginalPrice: ((product as any).supplierOriginalPrice || "").toString(),
        costPrice: ((product as any).costPrice || "").toString(),
        price: (product.price || "").toString(),
      });
    }
  };
  
  const [editingId, setEditingId] = useState<string | null>(null);
  const [printProducts, setPrintProducts] = useState<Array<{ id: string; name: string; barcode: string; price: number; barcodePrice?: number }>>([]);
  const [isPrintDialogOpen, setIsPrintDialogOpen] = useState(false);

  const [newProduct, setNewProduct] = useState({
    name: "",
    author: "",
    discountEnabled: false,
    discountPrice: "",
    price: "",
    costPrice: "",
    barcodePrice: "",
    wholesalePrice: "",
    stock: "",
    category: "",
    barcode: "",
    image: "",
    videoUrl: "",
    supplier: "",
    supplierPaymentMethod: "naqd",
    supplierCurrency: "uzs",
    supplierCurrencyRate: "",
    supplierOriginalPrice: "",
    isNew: false,
    unit: "dona"
  });
  const [inventoryTab, setInventoryTab] = useState<"all" | "available" | "low" | "out">("all");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newSupplierName, setNewSupplierName] = useState("");
  const [newSupplierPhone, setNewSupplierPhone] = useState("");
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, string>>({});
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Cloud storage upload hook
  const { uploadFile, isUploading } = useUpload({
    onSuccess: (response) => {
      setNewProduct(prev => ({ ...prev, image: response.objectPath }));
      toast({
        title: "Rasm saqlandi ✓",
        duration: 2000,
        className: "bg-green-500 text-white border-none",
      });
    },
    onError: (error) => {
      toast({
        title: "Rasm yuklanmadi",
        duration: 6000,
        variant: "destructive",
      });
    }
  });

  // Reset state when dialog closes
  useEffect(() => {
    if (!isAddDialogOpen) {
      setStep(1);
      setEditingId(null);
      setNewProduct({ name: "", author: "", discountEnabled: false, discountPrice: "", price: "", costPrice: "", barcodePrice: "", wholesalePrice: "", stock: "", category: "", barcode: "", image: "", videoUrl: "", supplier: "", supplierPaymentMethod: "naqd", supplierCurrency: "uzs", supplierCurrencyRate: "", supplierOriginalPrice: "", isNew: false, unit: "dona" });
      setCustomFieldValues({});
    }
  }, [isAddDialogOpen]);
  
  const handleEditProduct = (product: Product) => {
    setEditingId(product.id);
    setNewProduct({
      name: product.name,
      author: product.author,
      discountEnabled: product.discountPrice != null,
      discountPrice: product.discountPrice?.toString() || "",
      price: product.price.toString(),
      costPrice: (product.costPrice || 0).toString(),
      barcodePrice: ((product as any).barcodePrice || "").toString(),
      wholesalePrice: ((product as any).wholesalePrice || "").toString(),
      stock: product.stock.toString(),
      category: product.category,
      barcode: product.barcode,
      image: product.image,
      videoUrl: product.videoUrl || "",
      supplier: (product as any).supplier || "",
      supplierPaymentMethod: (product as any).supplierPaymentMethod || "naqd",
      supplierCurrency: (product as any).supplierCurrency || "uzs",
      supplierCurrencyRate: ((product as any).supplierCurrencyRate || "").toString(),
      supplierOriginalPrice: ((product as any).supplierOriginalPrice || "").toString(),
      isNew: product.isNew || false,
      unit: (product as any).unit || "dona"
    });
    setCustomFieldValues({
      description: (product as any).description || "",
      ...((product as any).metadata || {}),
    });
    setStep(2);
    setIsAddDialogOpen(true);
  };

  const handleDeleteProduct = async (productId: string, productName: string) => {
    if (!window.confirm(`"${productName}" mahsulotini o'chirishga ishonchingiz komilmi?`)) {
      return;
    }
    try {
      await deleteProduct(productId);
      toast({
        title: "Mahsulot o'chirildi ✓",
        description: `"${productName}" muvaffaqiyatli o'chirildi`,
        duration: 3000,
        className: "bg-green-500 text-white border-none",
      });
    } catch (error) {
      toast({
        title: "Xatolik",
        description: (error as Error)?.message || "Mahsulotni o'chirishda xatolik yuz berdi",
        duration: 3000,
        variant: "destructive",
      });
    }
  };

  const openScanner = (mode: "barcode" | "text", field: "barcode" | "name" | "author") => {
    setScannerMode(mode);
    setScanningField(field);
    setIsScannerOpen(true);
  };

  const handleScanResult = (result: string) => {
    setIsScannerOpen(false);
    
    if (scannerMode === "barcode") {
        checkIsbnAndProceed(result);
    } else {
        // Text Scan Result
        if (scanningField === "name") {
            setNewProduct(prev => ({ ...prev, name: result }));
        } else if (scanningField === "author") {
            setNewProduct(prev => ({ ...prev, author: result }));
        }
        toast({
            title: "Matn aniqlandi",
            description: `"${result}" maydonga yozildi`,
        });
    }
  };

  const checkIsbnAndProceed = (code: string) => {
    // Check if product already exists in our inventory
    const existing = products.find(p => p.barcode === code);
    
    if (existing) {
      toast({
        title: "Tovar mavjud!",
        description: `"${existing.name}" allaqachon bazada bor.`,
      });
      // Automatically open restock dialog for existing item
      setRestockProduct(existing);
      return;
    }

    // Check external DB
    const knownBook = KNOWN_BOOKS_DB[code];
    
    if (knownBook) {
      setNewProduct(prev => ({
        ...prev,
        barcode: code,
        name: knownBook.name,
        author: knownBook.author,
        category: knownBook.category,
        image: knownBook.image
      }));
      toast({
        title: "Tovar topildi!",
        description: "Ma'lumotlar avtomatik to'ldirildi",
      });
    } else {
      setNewProduct(prev => ({ ...prev, barcode: code }));
      toast({
        title: "Yangi tovar",
        description: "Iltimos, tovar ma'lumotlarini kiriting",
      });
    }
    
    setStep(2);
  };

  const handleManualIsbnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBarcode = newProduct.barcode.trim();
    if (cleanBarcode.length < 3) {
      toast({ title: "Shtrix kod juda qisqa", variant: "destructive" });
      return;
    }
    checkIsbnAndProceed(cleanBarcode);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 10 * 1024 * 1024) { // 10MB limit for cloud storage
        toast({
           title: "Rasm hajmi juda katta",
           description: "Iltimos 10MB dan kichik rasm yuklang",
           variant: "destructive"
        });
        return;
      }

      // Upload to cloud storage
      await uploadFile(file);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    
    try {
      const extraMetadata: Record<string, string> = {};
      for (const [key, val] of Object.entries(customFieldValues)) {
        if (key !== "name" && key !== "author" && key !== "description" && val) {
          extraMetadata[key] = val;
        }
      }

      const isUsd = newProduct.supplierCurrency === "usd";
      const supplierOriginalPrice = isUsd ? Number(newProduct.supplierOriginalPrice) || 0 : 0;
      const supplierCurrencyRate = isUsd ? Number(newProduct.supplierCurrencyRate) || 0 : 0;
      const currencyFields = {
        supplierCurrency: newProduct.supplierCurrency || "uzs",
        supplierCurrencyRate,
        supplierOriginalPrice,
      };
      if (isUsd && supplierOriginalPrice > 0 && supplierCurrencyRate > 0) {
        newProduct.costPrice = (usdCostInUzs(supplierOriginalPrice, supplierCurrencyRate) ?? "").toString();
      }

      const finalPrice = Number(newProduct.price) || 0;
      const fallbackPrice = finalPrice > 0 ? finalPrice : (Number(newProduct.barcodePrice) || Number(newProduct.wholesalePrice) || 0);

      const discountPrice = newProduct.discountEnabled ? Number(newProduct.discountPrice) : null;
      const campaignError = validateCampaign({ price: fallbackPrice, discountPrice });
      if (campaignError) throw new Error(campaignError);
      if (editingId) {
        await updateProduct(editingId, {
          name: newProduct.name,
          author: newProduct.author,
          price: fallbackPrice,
          discountPrice,
          costPrice: Number(newProduct.costPrice) || 0,
          barcodePrice: newProduct.barcodePrice ? Number(newProduct.barcodePrice) : undefined,
          wholesalePrice: newProduct.wholesalePrice ? Number(newProduct.wholesalePrice) : undefined,
          stock: Number(newProduct.stock),
          category: newProduct.category || categories[0]?.name || "Boshqa",
          barcode: newProduct.barcode.trim(),
          supplier: newProduct.supplier || "",
          supplierPaymentMethod: newProduct.supplierPaymentMethod || "naqd",
          ...currencyFields,
          description: customFieldValues.description || "",
          image: newProduct.image,
          videoUrl: newProduct.videoUrl || undefined,
          metadata: Object.keys(extraMetadata).length > 0 ? extraMetadata : undefined,
          isNew: newProduct.isNew,
          unit: newProduct.unit || "dona"
        });
        toast({
          title: "O'zgartirildi",
          description: `${newProduct.name} ma'lumotlari yangilandi`,
          className: "bg-green-500 text-white border-none",
        });
      } else {
        await addProduct({
          name: newProduct.name,
          author: newProduct.author,
          price: fallbackPrice,
          discountPrice,
          costPrice: Number(newProduct.costPrice) || 0,
          barcodePrice: newProduct.barcodePrice ? Number(newProduct.barcodePrice) : undefined,
          wholesalePrice: newProduct.wholesalePrice ? Number(newProduct.wholesalePrice) : undefined,
          stock: Number(newProduct.stock),
          category: newProduct.category || categories[0]?.name || "Boshqa",
          barcode: newProduct.barcode.trim(),
          supplier: newProduct.supplier || "",
          supplierPaymentMethod: newProduct.supplierPaymentMethod || "naqd",
          ...currencyFields,
          description: customFieldValues.description || "",
          image: newProduct.image || "",
          videoUrl: newProduct.videoUrl || undefined,
          metadata: Object.keys(extraMetadata).length > 0 ? extraMetadata : undefined,
          isNew: newProduct.isNew,
          unit: newProduct.unit || "dona"
        });
        toast({
          title: "Muvaffaqiyatli qo'shildi",
          description: `${newProduct.name} bazaga kiritildi`,
          className: "bg-green-500 text-white border-none",
        });
      }
      setIsAddDialogOpen(false);
    } catch (error: any) {
      console.error("Error saving product:", error);
      toast({
        title: "Xatolik yuz berdi",
        description: error?.message || "Ma'lumotni saqlashda xatolik. Qaytadan urinib ko'ring.",
        variant: "destructive",
      });
    }
  };

  const handleRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (restockProduct && restockAmount) {
      const amount = parseFloat(restockAmount);
      if (amount > 0) {
        try {
          const updates: any = {
            quantity: amount,
            supplier: restockData.supplier || "",
            supplierPaymentMethod: restockData.supplierPaymentMethod || "naqd",
            supplierCurrency: restockData.supplierCurrency || "uzs",
          };

          if (restockData.supplierCurrency === "usd") {
            updates.supplierOriginalPrice = restockData.supplierOriginalPrice ? Number(restockData.supplierOriginalPrice) : 0;
            updates.supplierCurrencyRate = restockData.supplierCurrencyRate ? Number(restockData.supplierCurrencyRate) : 0;
            if (updates.supplierOriginalPrice && updates.supplierCurrencyRate) {
              updates.costPrice = usdCostInUzs(updates.supplierOriginalPrice, updates.supplierCurrencyRate);
            } else if (restockData.costPrice) {
              updates.costPrice = Number(restockData.costPrice);
            }
          } else {
            updates.supplierOriginalPrice = 0;
            updates.supplierCurrencyRate = 0;
            updates.costPrice = restockData.costPrice ? Number(restockData.costPrice) : 0;
          }

          if (restockData.price) updates.price = Number(restockData.price);

          const response=await financialFetch(`/api/products/${restockProduct.id}/restock`,{method:'POST',headers:{'Content-Type':'application/json',...getAuthHeaders()},body:JSON.stringify(updates)});
          const result=await response.json();if(!response.ok)throw new Error(result.error||'Kirim saqlanmadi');
          await refreshProducts();
          toast({
            title: "Kirim qilindi",
            description: `${restockProduct.name} +${amount} ${(restockProduct as any)?.unit || "dona"} qo'shildi`,
            className: "bg-green-500 text-white border-none",
          });
          setRestockProduct(null);
          setRestockAmount("10");
          setIsAddDialogOpen(false);
        } catch (error) {
          toast({
            title: "Xatolik",
            description: "Kirim saqlashda xatolik yuz berdi. Qaytadan urinib ko'ring.",
            variant: "destructive",
          });
        }
      }
    }
  };

  // Memoize search + tab filtering and counters so they don't re-scan the whole
  // product list on every keystroke / unrelated re-render. With thousands of
  // products this was a major cause of UI freezes during navigation.
  const searchFiltered = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const terms = q.split(/\s+/).filter(Boolean);
    if (terms.length === 0) return products;
    return products.filter(product => {
      const haystack = [
        product.name,
        product.author,
        product.barcode,
        product.category,
        (product as any).description,
        (product as any).supplier,
      ].filter(Boolean).join(" ").toLowerCase();
      return terms.every(t => haystack.includes(t));
    });
  }, [products, searchQuery]);

  const filteredProducts = useMemo(() => {
    if (inventoryTab === "all") return searchFiltered;
    return searchFiltered.filter(product => {
      if (inventoryTab === "available") return product.stock > 5;
      if (inventoryTab === "low") return product.stock > 0 && product.stock <= 5;
      if (inventoryTab === "out") return product.stock <= 0;
      return true;
    });
  }, [searchFiltered, inventoryTab]);

  // Render the list in slices: thousands of rows (each with an image) built
  // in one go is what froze navigation. More rows load as the user scrolls.
  const PAGE_STEP = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  useEffect(() => { setVisibleCount(PAGE_STEP); }, [searchQuery, inventoryTab]);
  const renderedProducts = useMemo(() => filteredProducts.slice(0, visibleCount), [filteredProducts, visibleCount]);
  const hasMoreRows = visibleCount < filteredProducts.length;
  const productIndexById = useMemo(() => new Map(products.map((p, i) => [p.id, i] as const)), [products]);
  const isMobileView = useIsMobile();
  const sentinelObserver = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    sentinelObserver.current?.disconnect();
    if (!node) return;
    sentinelObserver.current = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) setVisibleCount(c => c + PAGE_STEP);
    }, { rootMargin: "600px" });
    sentinelObserver.current.observe(node);
  }, []);

  // Single-pass counter computation instead of 3 separate filter passes.
  const tabCounts = useMemo(() => {
    let available = 0, low = 0, out = 0;
    for (const p of searchFiltered) {
      if (p.stock > 5) available++;
      else if (p.stock > 0) low++;
      else out++;
    }
    return { all: searchFiltered.length, available, low, out };
  }, [searchFiltered]);

  // Tovar qiymati statistikasi — tenant uchun eng muhim ma'lumot:
  // umumiy ombordagi qiymat (tan narxi × qoldiq), sotuv qiymati,
  // va nasiyaga olingan tovarlardan qancha qarz qolganligi.
  // Hisoblash butun products bo'yicha (qidiruv/tab filterdan qat'iy nazar),
  // chunki bu — umumiy ombor balansi.
  const inventoryStats = useMemo(()=>({
    nasiyaCost:products.filter(p=>p.supplierPaymentMethod==='nasiya').reduce((sum,p)=>sum.add(new Money(p.costPrice||0).mul(p.stock)),new Money(0)).toNumber(),
    nasiyaDebt:supplierDebtSummary?.totals?.totalNasiya
  }),[products,supplierDebtSummary]);

  const fmt = (n: number) => formatUzs(n);
  const exportInventory = async () => {
    if (isOffline || !report || reportQuery.isFetching) return;
    setExporting(true);
    try {
      const response = await fetch(`/api/inventory/export?version=${report.version}`, { headers: getAuthHeaders(), cache: "no-store" });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (response.status === 409) await reportQuery.refetch();
        throw new Error(error.error || "Excelga yuklashda xatolik");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "ombor-reviziya.xlsx";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast({ title: "Excel tayyor", description: "Barcha mahsulotlar yuklandi. Reviziya qoldiqni o'zgartirmaydi." });
    } catch (error) {
      toast({ title: "Excel yuklanmadi", description: error instanceof Error ? error.message : "Qayta urinib ko'ring", variant: "destructive" });
    } finally { setExporting(false); }
  };

  const moveProduct = async (index: number, direction: "up" | "down") => {
    const newIndex = direction === "up" ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= products.length) return;
    
    const newProducts = [...products];
    const temp = newProducts[index];
    newProducts[index] = newProducts[newIndex];
    newProducts[newIndex] = temp;
    
    const orderedIds = newProducts.map(p => p.id);
    
    try {
      const res = await fetch("/api/products/reorder", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderedIds })
      });
      
      if (res.ok) {
        toast({
          title: "Tartib saqlandi ✓",
          duration: 1500,
          className: "bg-green-500 text-white border-none",
        });
        window.location.reload();
      }
    } catch (error) {
      toast({
        title: "Xatolik yuz berdi",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex flex-col md:flex-row min-h-screen font-sans" style={{backgroundColor: '#f1f5f9'}}>
      <SidebarNav />
      
      <div className="flex-1 flex flex-col min-w-0 bg-gray-50/50 pb-16 md:pb-0">
        <header className="h-16 bg-white border-b flex items-center justify-between px-4 md:px-6 shrink-0">
          <h1 className="text-lg md:text-xl font-semibold">Ombor</h1>
          <div className="flex items-center gap-4">
             <div className="text-xs md:text-sm text-muted-foreground">
                Jami: <span className="font-medium text-foreground">{products.length} ta</span>
             </div>
          </div>
        </header>

        <div className="p-4 md:p-6 flex-1 overflow-hidden flex flex-col">
          {/* Ombor balansi: tan narx, sotuv narx, nasiya qarz */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 mb-4">
            <div className="bg-white rounded-lg border p-3 md:p-4" data-testid="stat-total-cost">
              <div className="text-[10px] md:text-xs text-muted-foreground">Jami tan narx</div>
              <div className="text-sm md:text-lg font-semibold mt-1 text-blue-600 truncate">
                {formatUsd(valuation.totalUsd)} <span className="text-[10px] md:text-xs font-normal text-muted-foreground">$</span>
              </div>
              <div className="text-sm font-semibold text-slate-700 mt-1" data-testid="stat-total-cost-uzs">
                {formatUzs(valuation.totalCostUzs)} <span className="text-xs font-normal">so'm</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                {valuation.partial ? "USD aniqlangan mahsulotlar bo'yicha" : "Barcha mahsulotlar bo'yicha"}
              </div>
            </div>
            <div className="bg-white rounded-lg border p-3 md:p-4" data-testid="stat-total-sale">
              <div className="text-[10px] md:text-xs text-muted-foreground">Sotuv qiymati</div>
              <div className="text-sm md:text-lg font-semibold mt-1 text-emerald-600 truncate">
                {Number(valuation.totalSaleUzs).toLocaleString('uz-UZ', { maximumFractionDigits: 2 })} <span className="text-[10px] md:text-xs font-normal text-muted-foreground">so'm</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Qoldiq × sotuv narxi; tushum emas
              </div>
            </div>
            <div className="bg-white rounded-lg border p-3 md:p-4" data-testid="stat-nasiya-cost">
              <div className="text-[10px] md:text-xs text-muted-foreground">Nasiya tovar</div>
              <div className="text-sm md:text-lg font-semibold mt-1 text-orange-600 truncate">
                {fmt(inventoryStats.nasiyaCost)} <span className="text-[10px] md:text-xs font-normal text-muted-foreground">so'm</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Tan narx bo'yicha
              </div>
            </div>
            <div className="bg-white rounded-lg border p-3 md:p-4" data-testid="stat-nasiya-debt">
              <div className="text-[10px] md:text-xs text-muted-foreground">Qolgan qarz</div>
              <div className="text-sm md:text-lg font-semibold mt-1 text-red-600 truncate">
                {supplierDebtSummary ? fmt(inventoryStats.nasiyaDebt||0) : "Aniqlanmagan"} <span className="text-[10px] md:text-xs font-normal text-muted-foreground">so'm</span>
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                Tasdiqlangan ta’minotchi qarzi
                {(supplierDebtSummary?.totals?.unknownDebtCount||0)>0&&<span className="text-amber-700 block">Qisman: {supplierDebtSummary.totals.unknownDebtCount} ta eski qarz tasdiqlanmagan</span>}
              </div>
            </div>
          </div>

          <div className="mb-4 rounded-lg border bg-white p-3 text-xs space-y-1" data-testid="inventory-valuation-note">
            <p className="font-medium">Qoldiq: {Object.entries(valuation.quantities).map(([unit, q]) => `${Number(q).toLocaleString('uz-UZ')} ${unit}`).join(" · ") || "0"}</p>
            <p className={valuation.partial ? "text-amber-800" : "text-muted-foreground"}>
              {[
                valuation.unknownCount > 0 && `USD aniqlanmagan: ${valuation.unknownCount} ta`,
                valuation.uzsCount > 0 && `Kirim UZSda: ${valuation.uzsCount} ta`,
                valuation.restoredCount > 0 && `Saqlangan kursdan: ${valuation.restoredCount} ta`,
                valuation.invalidCount > 0 && `Xato qoldiq: ${valuation.invalidCount} ta`,
                valuation.invalidSaleCount > 0 && `Xato sotuv qiymati: ${valuation.invalidSaleCount} ta`,
                valuation.invalidCostCount > 0 && `So'm tannarxi aniqlanmagan: ${valuation.invalidCostCount} ta`,
              ].filter(Boolean).join(" · ") || "USD tannarxlari to'liq qayd etilgan"}
            </p>
            <p className="text-muted-foreground">{report ? `${tenant?.name || "Do'kon"} · Server hisobi: ${new Date(report.generatedAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })} (Toshkent)` : "Keshdagi ma'lumot — server reviziyasi tasdiqlanmagan"}. Kartalar va Excel barcha mahsulotlar bo'yicha.</p>
            <details className="text-muted-foreground"><summary className="cursor-pointer">Tannarx qanday hisoblangan?</summary>
              <p className="mt-1">Joriy tannarx × qoldiq. So'm qiymati kirimda saqlangan tannarx bo'yicha, bugungi kursda qayta hisoblanmaydi. USD jamisi faqat dollardagi tannarxi aniqlangan mahsulotlarni qamraydi; so'm jamisi esa so'm tannarxi ma'lum barcha mahsulotlar bo'yicha. Qayta kirim narxi butun qoldiqqa qo'llanadi. Kursdan tiklangan narxning kirim sanasi qayd etilmagan.</p>
            </details>
            {isOffline && <p className="text-amber-800">Offline rejim. Joriy reviziya Excelini yuklash uchun internetga ulaning.</p>}
            {reportQuery.isError && !isOffline && <p className="text-red-700">Server hisobi olinmadi. <button className="underline" onClick={() => reportQuery.refetch()}>Qayta yuklash</button></p>}
          </div>
          <div className="flex gap-1 mb-4 bg-white rounded-lg p-1 border overflow-x-auto">
            {[
              { key: "all" as const, label: "Barchasi", count: tabCounts.all },
              { key: "available" as const, label: "Mavjud", count: tabCounts.available },
              { key: "low" as const, label: "Kam qolgan", count: tabCounts.low },
              { key: "out" as const, label: "Qolmagan", count: tabCounts.out },
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setInventoryTab(tab.key)}
                className={cn(
                  "flex-1 shrink-0 min-w-max px-3 py-2 rounded-md text-sm font-medium transition-all whitespace-nowrap",
                  inventoryTab === tab.key
                    ? tab.key === "out" ? "bg-red-500 text-white shadow-sm" 
                      : tab.key === "low" ? "bg-orange-500 text-white shadow-sm"
                      : "bg-primary text-white shadow-sm"
                    : "text-muted-foreground hover:bg-gray-100"
                )}
                data-testid={`tab-inventory-${tab.key}`}
              >
                {tab.label}
                <span className={cn(
                  "ml-1.5 text-xs px-1.5 py-0.5 rounded-full",
                  inventoryTab === tab.key ? "bg-white/20" : "bg-gray-100"
                )}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between mb-6 gap-3">
            <div className="relative flex-1 w-full md:max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input 
                placeholder="Qidiruv..." 
                className="pl-9 bg-white w-full"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" className="gap-2" data-testid="button-export-inventory"
                disabled={isOffline || !report || reportQuery.isFetching || reportQuery.isError || exporting}
                onClick={exportInventory} title="Barcha mahsulotlar — qidiruv va filtrlardan qat'i nazar">
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 text-emerald-700" />}
                Excelga yuklash
              </Button>
              <Button 
                variant="outline" 
                className="gap-2 flex-1 md:flex-none justify-center"
                onClick={() => {
                  setPrintProducts(filteredProducts.map(p => ({ id: p.id, name: p.name, barcode: p.barcode, price: p.price, barcodePrice: (p as any).barcodePrice })));
                  setIsPrintDialogOpen(true);
                }}
                data-testid="button-print-all-barcodes"
              >
                <Printer className="h-4 w-4" />
                <span className="hidden sm:inline">Barcode</span>
              </Button>

              <Button variant="outline" className="gap-2 flex-1 md:flex-none justify-center">
                <Filter className="h-4 w-4" />
                Filter
              </Button>
              
              <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen} modal={true}>
                <DialogTrigger asChild>
                  <Button className="gap-2 flex-1 md:flex-none justify-center">
                    <Plus className="h-4 w-4" />
                    <span className="hidden sm:inline">Yangi tovar</span>
                    <span className="sm:hidden">Qo'shish</span>
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto" onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
                  <DialogHeader>
                    <DialogTitle>
                      {step === 1 ? "1-qadam: Shtrix kodni aniqlash" : "2-qadam: Ma'lumotlarni to'ldirish"}
                    </DialogTitle>
                  </DialogHeader>

                  {step === 1 ? (
                    <div className="py-6 flex flex-col items-center gap-6">
                      <div className="w-full flex flex-col items-center gap-4 p-6 border-2 border-dashed rounded-xl bg-gray-50 hover:bg-gray-100 transition-colors cursor-pointer" onClick={() => openScanner("barcode", "barcode")}>
                        <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                          <ScanBarcode className="h-8 w-8 text-primary" />
                        </div>
                        <div className="text-center">
                          <h3 className="font-medium">Skanerni ishga tushirish</h3>
                          <p className="text-sm text-muted-foreground">Kamerani ochish uchun bosing</p>
                        </div>
                      </div>

                      <div className="relative w-full">
                        <div className="absolute inset-0 flex items-center">
                          <span className="w-full border-t" />
                        </div>
                        <div className="relative flex justify-center text-xs uppercase">
                          <span className="bg-background px-2 text-muted-foreground">Yoki qo'lda kiriting</span>
                        </div>
                      </div>

                      <form onSubmit={handleManualIsbnSubmit} className="w-full flex gap-2">
                        <Input 
                          placeholder="ISBN / Shtrix kod..." 
                          className="font-mono text-lg"
                          value={newProduct.barcode}
                          onChange={(e) => setNewProduct({...newProduct, barcode: e.target.value})}
                          autoFocus
                        />
                        <Button type="submit" disabled={!newProduct.barcode}>
                          Davom etish
                          <ArrowRight className="h-4 w-4 ml-2" />
                        </Button>
                      </form>

                      <Button 
                        type="button" 
                        variant="outline" 
                        className="w-full text-muted-foreground"
                        onClick={() => {
                          const autoCode = `AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
                          setNewProduct(prev => ({ ...prev, barcode: autoCode }));
                          setStep(2);
                        }}
                        data-testid="button-skip-barcode"
                      >
                        Kodsiz davom etish (avto-kod yaratiladi)
                      </Button>
                    </div>
                  ) : (
                    <form onSubmit={handleAddProduct}>
                      <div className="grid gap-4 py-4">
                        <div className="flex items-center justify-between bg-blue-50 p-3 rounded-lg border border-blue-100">
                          <div className="flex items-center gap-2">
                            <ScanBarcode className="h-4 w-4 text-blue-600" />
                            <span className="font-mono font-medium text-blue-900">{newProduct.barcode}</span>
                          </div>
                          <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)} className="h-8 text-blue-600 hover:text-blue-800 hover:bg-blue-100">
                            <RotateCcw className="h-3 w-3 mr-1" />
                            O'zgartirish
                          </Button>
                        </div>

                        {/* Image Upload Section */}
                        <div className="flex justify-center mb-2">
                           <div className="relative group cursor-pointer" onClick={() => !isUploading && fileInputRef.current?.click()}>
                             <div className="w-24 h-36 bg-gray-100 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center overflow-hidden hover:bg-gray-50 transition-colors">
                                {isUploading ? (
                                  <div className="flex flex-col items-center text-blue-500">
                                    <Loader2 className="h-8 w-8 mb-1 animate-spin" />
                                    <span className="text-[10px]">Yuklanmoqda...</span>
                                  </div>
                                ) : newProduct.image ? (
                                  <img src={newProduct.image} alt="Preview" className="w-full h-full object-cover" />
                                ) : (
                                  <div className="flex flex-col items-center text-gray-400">
                                    <ImageIcon className="h-8 w-8 mb-1" />
                                    <span className="text-[10px]">Rasm yuklash</span>
                                  </div>
                                )}
                                
                                {!isUploading && (
                                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                     <Upload className="h-6 w-6 text-white" />
                                  </div>
                                )}
                             </div>
                             <input 
                               type="file" 
                               ref={fileInputRef}
                               className="hidden" 
                               accept="image/*"
                               onChange={handleImageUpload}
                               disabled={isUploading}
                             />
                           </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          {productFields.map((field: any, idx: number) => {
                            const isBuiltIn = field.key === "name" || field.key === "author";
                            if (field.key === "author" && !isFieldVisible("author")) return null;
                            if (field.key === "description" && !isFieldVisible("description")) return null;
                            const fieldValue = field.key === "name" ? newProduct.name : field.key === "author" ? newProduct.author : (customFieldValues[field.key] || "");
                            return (
                              <div key={field.key} className={`space-y-2 ${idx === 0 ? 'col-span-2' : 'col-span-2 sm:col-span-1'}`}>
                                <Label htmlFor={field.key}>{field.label}</Label>
                                <div className="flex gap-2">
                                  <Input 
                                    id={field.key} 
                                    required={field.required !== false}
                                    value={fieldValue}
                                    onChange={(e) => {
                                      if (field.key === "name") setNewProduct(prev => ({...prev, name: e.target.value}));
                                      else if (field.key === "author") setNewProduct(prev => ({...prev, author: e.target.value}));
                                      else setCustomFieldValues(prev => ({...prev, [field.key]: e.target.value}));
                                    }}
                                    placeholder={field.label}
                                    className={idx === 0 ? "font-medium" : ""}
                                  />
                                  {isBuiltIn && (
                                    <Button 
                                      type="button" 
                                      variant="outline" 
                                      size="icon"
                                      title="Kamera orqali o'qish"
                                      onClick={() => openScanner("text", field.key as "name" | "author")}
                                    >
                                      <ScanText className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {isFieldVisible("category") && <div className="space-y-2 col-span-2 sm:col-span-1">
                            <Label htmlFor="category">Kategoriya</Label>
                            <div className="flex gap-1">
                              <Select 
                                value={newProduct.category} 
                                onValueChange={(val) => setNewProduct({...newProduct, category: val})}
                              >
                                <SelectTrigger className="flex-1">
                                  <SelectValue placeholder="Tanlang" />
                                </SelectTrigger>
                                <SelectContent className="max-h-60 overflow-y-auto">
                                  {categories.map(c => (
                                    <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button type="button" variant="outline" size="icon" className="shrink-0" title="Yangi kategoriya qo'shish" data-testid="button-add-inline-category">
                                    <Plus className="h-4 w-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent className="sm:max-w-sm" onClick={(e) => e.stopPropagation()}>
                                  <DialogHeader>
                                    <DialogTitle>Yangi kategoriya</DialogTitle>
                                  </DialogHeader>
                                  <div className="space-y-3">
                                    <Input
                                      placeholder="Kategoriya nomi..."
                                      value={newCategoryName}
                                      onChange={(e) => setNewCategoryName(e.target.value)}
                                      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                                      data-testid="input-inline-category-name"
                                    />
                                  </div>
                                  <DialogFooter>
                                    <Button
                                      type="button"
                                      disabled={!newCategoryName.trim()}
                                      onClick={async () => {
                                        if (!newCategoryName.trim()) return;
                                        try {
                                          const res = await fetch("/api/categories", {
                                            method: "POST",
                                            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                            body: JSON.stringify({ name: newCategoryName.trim() }),
                                          });
                                          if (res.ok) {
                                            setNewProduct(prev => ({ ...prev, category: newCategoryName.trim() }));
                                            setNewCategoryName("");
                                            queryClient.invalidateQueries({ queryKey: ["/api/categories"] });
                                            toast({ title: "Kategoriya qo'shildi", className: "bg-green-500 text-white border-none", duration: 2000 });
                                          } else {
                                            toast({ title: "Xatolik", variant: "destructive" });
                                          }
                                        } catch (err) {
                                          console.error(err);
                                          toast({ title: "Xatolik", variant: "destructive" });
                                        }
                                      }}
                                      data-testid="button-save-inline-category"
                                    >
                                      Qo'shish
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                            </div>
                          </div>}
                          {isFieldVisible("supplier") && <div className="space-y-2 col-span-2">
                            <Label htmlFor="supplier" className="flex items-center gap-1.5">
                              <Truck className="h-3.5 w-3.5 text-muted-foreground" />
                              Tovar beruvchi
                            </Label>
                            <div className="flex gap-2">
                              <Select value={newProduct.supplier || "none"} onValueChange={(val) => setNewProduct({...newProduct, supplier: val === "none" ? "" : val})}>
                                <SelectTrigger className="flex-1 bg-white" data-testid="select-supplier">
                                  <SelectValue placeholder="Tanlang" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">Tanlanmagan</SelectItem>
                                  {(suppliersList || []).filter((s: any) => s.isActive).map((s: any) => (
                                    <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Select value={newProduct.supplierPaymentMethod} onValueChange={(val) => setNewProduct({...newProduct, supplierPaymentMethod: val})}>
                                <SelectTrigger className="w-[100px] bg-white" data-testid="select-supplier-payment">
                                  <SelectValue placeholder="To'lov" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="naqd">Naqd</SelectItem>
                                  <SelectItem value="karta">Karta</SelectItem>
                                  <SelectItem value="nasiya">Nasiya</SelectItem>
                                </SelectContent>
                              </Select>
                              <Select value={newProduct.supplierCurrency} onValueChange={(val) => {
                                const updates: any = { supplierCurrency: val };
                                if (val === "usd") {
                                  const defaultRate = tenantSettings?.defaultDollarRate || 0;
                                  if (!newProduct.supplierCurrencyRate && defaultRate > 0) {
                                    updates.supplierCurrencyRate = defaultRate.toString();
                                  }
                                  updates.supplierOriginalPrice = updates.supplierOriginalPrice || "";
                                  const rate = Number(updates.supplierCurrencyRate || newProduct.supplierCurrencyRate) || 0;
                                  const origPrice = Number(updates.supplierOriginalPrice || newProduct.supplierOriginalPrice) || 0;
                                  if (rate > 0 && origPrice > 0) {
                                    updates.costPrice = (usdCostInUzs(origPrice, rate) ?? "").toString();
                                  }
                                }
                                if (val === "uzs") {
                                  updates.supplierCurrencyRate = "";
                                  updates.supplierOriginalPrice = "";
                                }
                                setNewProduct(prev => ({...prev, ...updates}));
                              }}>
                                <SelectTrigger className="w-[90px] bg-white" data-testid="select-supplier-currency">
                                  <SelectValue placeholder="Valyuta" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="uzs">So'm</SelectItem>
                                  <SelectItem value="usd">Dollar</SelectItem>
                                </SelectContent>
                              </Select>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button type="button" variant="outline" size="icon" className="shrink-0" data-testid="button-add-supplier">
                                    <Plus className="h-4 w-4" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent className="max-w-sm">
                                  <DialogHeader><DialogTitle>Yangi tovar beruvchi</DialogTitle></DialogHeader>
                                  <div className="space-y-3">
                                    <Input
                                      placeholder="Nomi"
                                      value={newSupplierName}
                                      onChange={(e) => setNewSupplierName(e.target.value)}
                                      data-testid="input-new-supplier-name"
                                    />
                                    <Input
                                      placeholder="Telefon (ixtiyoriy)"
                                      value={newSupplierPhone}
                                      onChange={(e) => setNewSupplierPhone(e.target.value)}
                                      data-testid="input-new-supplier-phone"
                                    />
                                  </div>
                                  <DialogFooter>
                                    <Button
                                      onClick={async () => {
                                        if (!newSupplierName.trim()) return;
                                        try {
                                          await fetch("/api/suppliers", {
                                            method: "POST",
                                            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                            body: JSON.stringify({ name: newSupplierName.trim(), phone: newSupplierPhone.trim() }),
                                          });
                                          queryClient.invalidateQueries({ queryKey: ["suppliers"] });
                                          setNewProduct(prev => ({ ...prev, supplier: newSupplierName.trim() }));
                                          setNewSupplierName("");
                                          setNewSupplierPhone("");
                                        } catch {}
                                      }}
                                      disabled={!newSupplierName.trim()}
                                      data-testid="button-save-supplier"
                                    >
                                      Qo'shish
                                    </Button>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                            </div>
                          </div>}
                        </div>

                        <div className="bg-gray-50 p-4 rounded-lg space-y-3">
                          <Label className="text-sm font-semibold text-gray-700">Narxlar</Label>
                          <div className="grid grid-cols-2 gap-3">
                            {isFieldVisible("costPrice") && newProduct.supplierCurrency === "usd" ? (
                            <div className="space-y-1 col-span-2">
                              <Label className="text-xs text-muted-foreground">Tan narxi (dollar)</Label>
                              <div className="grid grid-cols-3 gap-2">
                                <div className="space-y-1">
                                  <span className="text-[10px] text-muted-foreground">Narx ($)</span>
                                  <Input
                                    type="number"
                                    placeholder="100"
                                    value={newProduct.supplierOriginalPrice}
                                    onChange={(e) => {
                                      const origPrice = e.target.value;
                                      const rate = Number(newProduct.supplierCurrencyRate) || 0;
                                      const costPrice = (usdCostInUzs(origPrice, rate) ?? "").toString();
                                      setNewProduct(prev => ({...prev, supplierOriginalPrice: origPrice, costPrice}));
                                    }}
                                    className="bg-white h-9"
                                    data-testid="input-original-price"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <span className="text-[10px] text-muted-foreground">Kurs (1$=?so'm)</span>
                                  <Input
                                    type="number"
                                    placeholder="12200"
                                    value={newProduct.supplierCurrencyRate}
                                    onChange={(e) => {
                                      const rate = e.target.value;
                                      const origPrice = Number(newProduct.supplierOriginalPrice) || 0;
                                      const costPrice = (usdCostInUzs(origPrice, rate) ?? "").toString();
                                      setNewProduct(prev => ({...prev, supplierCurrencyRate: rate, costPrice}));
                                    }}
                                    className="bg-white h-9"
                                    data-testid="input-currency-rate"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <span className="text-[10px] text-muted-foreground">Jami (so'm)</span>
                                  <Input
                                    type="number"
                                    value={newProduct.costPrice}
                                    readOnly
                                    className="bg-gray-100 h-9 font-semibold"
                                    data-testid="input-cost-price-calculated"
                                  />
                                </div>
                              </div>
                            </div>
                            ) : isFieldVisible("costPrice") ? (
                            <div className="space-y-1">
                              <Label htmlFor="costPrice" className="text-xs text-muted-foreground">Tan narxi (so'm)</Label>
                              <Input 
                                id="costPrice" 
                                type="number" 
                                required
                                placeholder="Kelish narxi"
                                value={newProduct.costPrice}
                                onChange={(e) => setNewProduct({...newProduct, costPrice: e.target.value})}
                                className="bg-white h-9"
                              />
                            </div>
                            ) : null}
                            {isFieldVisible("price") && (
                            <div className="space-y-1">
                              <Label htmlFor="price" className="text-xs text-muted-foreground">Sotish narxi (so'm)</Label>
                              <Input 
                                id="price" 
                                type="number" 
                                required
                                value={newProduct.price}
                                onChange={(e) => setNewProduct({...newProduct, price: e.target.value})}
                                className="bg-white h-9"
                              />
                            </div>
                            )}
                            <div className="space-y-2 col-span-full rounded-lg border p-3">
                              <label className="flex items-center gap-2 text-sm font-medium">
                                <input type="checkbox" checked={newProduct.discountEnabled} onChange={e => setNewProduct({...newProduct, discountEnabled: e.target.checked})} data-testid="toggle-campaign" />
                                Chegirma qo'llash
                              </label>
                              {newProduct.discountEnabled && <>
                                <Label htmlFor="discountPrice">Chegirmali narx (so'm)</Label>
                                <Input id="discountPrice" type="number" min="1" step="1" required value={newProduct.discountPrice} onChange={e => setNewProduct({...newProduct, discountPrice: e.target.value})} data-testid="input-discount-price" />
                                {validateCampaign({price: Number(newProduct.price), discountPrice: Number(newProduct.discountPrice)})
                                  ? <p className="text-xs text-red-600">Chegirma narxi oddiy narxdan kichik va noldan katta bo'lsin.</p>
                                  : <ProductPrice product={{price: Number(newProduct.price), discountPrice: Number(newProduct.discountPrice)}} />}
                              </>}
                              <p className="text-xs text-muted-foreground">Mahsulot aksiyasi. Kassadagi qo'lda chegirma yoki ustama alohida qo'llanadi. Ulgurji va etiketka narxi o'zgarmaydi.</p>
                            </div>
                            {isFieldVisible("barcodePrice") && (
                            <div className="space-y-1">
                              <Label htmlFor="barcodePrice" className="text-xs text-muted-foreground">Barkod narxi (so'm)</Label>
                              <Input 
                                id="barcodePrice" 
                                type="number" 
                                placeholder="Faqat etiketkada"
                                value={newProduct.barcodePrice}
                                onChange={(e) => setNewProduct({...newProduct, barcodePrice: e.target.value})}
                                className="bg-white h-9"
                              />
                            </div>
                            )}
                            {isFieldVisible("wholesalePrice") && (
                            <div className="space-y-1">
                              <Label htmlFor="wholesalePrice" className="text-xs text-muted-foreground">Ulgurchi narx (so'm)</Label>
                              <Input 
                                id="wholesalePrice" 
                                type="number" 
                                placeholder="Ulgurchi narx"
                                value={newProduct.wholesalePrice}
                                onChange={(e) => setNewProduct({...newProduct, wholesalePrice: e.target.value})}
                                className="bg-white h-9"
                              />
                            </div>
                            )}
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="stock" className="text-xs text-muted-foreground">
                              Miqdori ({newProduct.unit === "dona" ? "dona" : newProduct.unit})
                            </Label>
                            <div className="flex gap-2">
                              <Input 
                                id="stock" 
                                type="number" 
                                step={newProduct.unit === "dona" ? "1" : "0.1"}
                                required
                                value={newProduct.stock}
                                onChange={(e) => setNewProduct({...newProduct, stock: e.target.value})}
                                className="bg-white h-9 flex-1"
                                data-testid="input-stock"
                              />
                              <Select value={newProduct.unit} onValueChange={(val) => setNewProduct({...newProduct, unit: val})}>
                                <SelectTrigger className="w-24 h-9" data-testid="select-unit">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="dona">Dona</SelectItem>
                                  <SelectItem value="litr">Litr</SelectItem>
                                  <SelectItem value="kg">Kg</SelectItem>
                                  <SelectItem value="metr">Metr</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </div>

                        {isFieldVisible("videoUrl") && (
                        <div className="space-y-2">
                          <Label htmlFor="videoUrl" className="flex items-center gap-2">
                            <Youtube className="h-4 w-4 text-red-500" />
                            YouTube video (ixtiyoriy)
                          </Label>
                          <Input 
                            id="videoUrl" 
                            type="url" 
                            placeholder="https://www.youtube.com/watch?v=..."
                            value={newProduct.videoUrl}
                            onChange={(e) => setNewProduct({...newProduct, videoUrl: e.target.value})}
                            className="font-mono text-sm"
                          />
                          <p className="text-xs text-muted-foreground">Video qo'shsangiz, tovar kartasida "Batafsil video" tugmasi ko'rinadi</p>
                        </div>
                        )}

                        {isFieldVisible("isNew") && (
                        <div className="flex items-center gap-3 p-3 rounded-lg border border-dashed border-green-300 bg-green-50">
                          <input
                            type="checkbox"
                            id="isNew"
                            checked={newProduct.isNew}
                            onChange={(e) => setNewProduct({...newProduct, isNew: e.target.checked})}
                            className="w-5 h-5 accent-green-600 rounded"
                            data-testid="checkbox-is-new"
                          />
                          <Label htmlFor="isNew" className="cursor-pointer flex-1">
                            <span className="font-semibold text-green-700">🆕 "YANGI" deb belgilash</span>
                            <p className="text-xs text-green-600 mt-0.5">Bu mahsulot do'konda alohida dizayn bilan ajralib ko'rinadi</p>
                          </Label>
                        </div>
                        )}
                      </div>
                      <DialogFooter className="gap-2">
                        <Button type="button" variant="outline" onClick={() => setIsAddDialogOpen(false)}>Bekor qilish</Button>
                        <Button 
                          type="submit" 
                          className="gap-2"
                          onClick={(e) => {
                            if (e.currentTarget.form) {
                              e.preventDefault();
                              handleAddProduct(e as any);
                            }
                          }}
                          style={{backgroundColor: '#3b82f6', color: '#ffffff'}}
                        >
                          <Check className="h-4 w-4" />
                          Saqlash
                        </Button>
                      </DialogFooter>
                    </form>
                  )}
                </DialogContent>
              </Dialog>
            </div>
          </div>

          {/* Desktop Table View */}
          {!isMobileView && <div className="hidden md:block bg-white rounded-lg border shadow-sm flex-1 overflow-hidden">
            <div className="overflow-y-auto h-full">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[60px]">Tartib</TableHead>
                    <TableHead className="w-[80px]">Rasm</TableHead>
                    <TableHead>Nomi</TableHead>
                    <TableHead>Kategoriya</TableHead>
                    <TableHead>Shtrix kod</TableHead>
                    <TableHead className="text-right">Tan narx ($ / so'm)</TableHead>
                    <TableHead className="text-right">Sotuv narxi (so'm)</TableHead>
                    <TableHead className="text-right">Qoldiq</TableHead>
                    <TableHead className="w-[50px]"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {renderedProducts.map((product, index) => (
                    <TableRow key={product.id}>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => moveProduct(productIndexById.get(product.id) ?? -1, "up")}
                            disabled={productIndexById.get(product.id) === 0}
                          >
                            <ChevronUp className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => moveProduct(productIndexById.get(product.id) ?? -1, "down")}
                            disabled={productIndexById.get(product.id) === products.length - 1}
                          >
                            <ChevronDown className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="w-10 h-14 bg-gray-100 rounded overflow-hidden">
                          <ProductImage src={product.image} alt={product.name} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium">{product.name}</span>
                          {product.isNew && (
                            <span className="bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-md tracking-wide">YANGI</span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">{product.author}</div>
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                          {product.category}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {product.barcode}
                      </TableCell>
                      <TableCell className="text-right text-xs">{costCell(product)}</TableCell>
                      <TableCell className="text-right font-medium">
                        <ProductPrice product={product} />
                      </TableCell>
                      <TableCell className="text-right">
                        <span className={`font-medium ${product.stock < 10 ? 'text-red-500' : 'text-green-600'}`}>
                          {product.stock} {(product as any).unit || "dona"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Amallar</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => setRestockProduct(product)}>
                              <PackagePlus className="mr-2 h-4 w-4" />
                              Kirim qilish
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleEditProduct(product)}>
                              <RotateCcw className="mr-2 h-4 w-4" />
                              Tahrirlash
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                              setPrintProducts([{ id: product.id, name: product.name, barcode: product.barcode, price: product.price, barcodePrice: (product as any).barcodePrice }]);
                              setIsPrintDialogOpen(true);
                            }}>
                              <Printer className="mr-2 h-4 w-4" />
                              Barcode chop etish
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              onClick={() => handleDeleteProduct(product.id, product.name)}
                              className="text-red-600 focus:text-red-600"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              O'chirish
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {hasMoreRows && <div ref={sentinelRef} className="h-10" aria-hidden />}
            </div>
          </div>}

          {/* Mobile Card View */}
          {isMobileView && <div className="md:hidden flex-1 overflow-y-auto space-y-4 pb-20">
            {renderedProducts.map((product) => (
              <Card key={product.id} className="overflow-hidden">
                <CardContent className="p-3">
                  <div className="flex gap-3">
                    <div className="w-16 h-24 bg-gray-100 rounded overflow-hidden flex-shrink-0">
                      <ProductImage src={product.image} alt={product.name} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-medium text-sm truncate pr-2">{product.name}</h3>
                            {product.isNew && (
                              <span className="bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded shrink-0">YANGI</span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">{product.author}</p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-6 w-6 -mt-1 -mr-1">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Amallar</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => setRestockProduct(product)}>
                              <PackagePlus className="mr-2 h-4 w-4" />
                              Kirim qilish
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleEditProduct(product)}>
                              <RotateCcw className="mr-2 h-4 w-4" />
                              Tahrirlash
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => {
                              setPrintProducts([{ id: product.id, name: product.name, barcode: product.barcode, price: product.price, barcodePrice: (product as any).barcodePrice }]);
                              setIsPrintDialogOpen(true);
                            }}>
                              <Printer className="mr-2 h-4 w-4" />
                              Barcode chop etish
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              onClick={() => handleDeleteProduct(product.id, product.name)}
                              className="text-red-600 focus:text-red-600"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              O'chirish
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      
                      <div className="mt-2 flex flex-wrap gap-2">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-gray-100 text-gray-800">
                          {product.category}
                        </span>
                      </div>
                      
                      <div className="mt-2 text-xs">Tan narx: {costCell(product)}</div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="font-bold text-primary">
                          <ProductPrice product={product} />
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">Qoldiq:</span>
                          <span className={`font-medium ${product.stock < 10 ? 'text-red-500' : 'text-green-600'}`}>
                            {product.stock} {(product as any).unit || "dona"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
            {hasMoreRows && <div ref={sentinelRef} className="h-10" aria-hidden />}
          </div>}
        </div>
      </div>
      
      <ScannerOverlay 
        isOpen={isScannerOpen} 
        onClose={() => setIsScannerOpen(false)} 
        onScan={handleScanResult}
        mode={scannerMode}
      />

      <BarcodePrintDialog
        products={printProducts}
        open={isPrintDialogOpen}
        onClose={() => { setIsPrintDialogOpen(false); setPrintProducts([]); }}
      />

      <Dialog open={!!restockProduct} onOpenChange={(open) => !open && setRestockProduct(null)}>
        <DialogContent className="sm:max-w-[500px] p-0 overflow-hidden">
          <div className="bg-gradient-to-r from-blue-600 to-blue-700 px-6 py-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/20 flex items-center justify-center">
                <PackagePlus className="h-5 w-5 text-white" />
              </div>
              <div>
                <DialogTitle className="text-white text-lg font-bold">Omborga kirim qilish</DialogTitle>
                <p className="text-blue-100 text-sm mt-0.5">{restockProduct?.name}</p>
              </div>
            </div>
          </div>
          
          <div className="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto">
            <div className="bg-blue-50 rounded-xl p-4 border border-blue-100">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-blue-500 font-medium">Hozirgi zaxira</p>
                  <p className="text-2xl font-bold text-blue-700">{restockProduct?.stock || 0} <span className="text-sm font-normal">{(restockProduct as any)?.unit || "dona"}</span></p>
                </div>
                <ArrowRight className="h-5 w-5 text-blue-300" />
                <div>
                  <p className="text-xs text-green-500 font-medium">Yangi zaxira</p>
                  <p className="text-2xl font-bold text-green-600">{((restockProduct?.stock || 0) + (parseFloat(restockAmount) || 0)).toFixed(1).replace(/\.0$/, '')} <span className="text-sm font-normal">{(restockProduct as any)?.unit || "dona"}</span></p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">Qo'shiladigan miqdor ({(restockProduct as any)?.unit || "dona"})</Label>
              <Input
                type="number"
                step={(restockProduct as any)?.unit === "dona" || !(restockProduct as any)?.unit ? "1" : "0.1"}
                value={restockAmount}
                onChange={(e) => setRestockAmount(e.target.value)}
                className="h-12 text-lg font-bold text-center border-2 border-blue-200 focus:border-blue-500"
                data-testid="input-restock-amount"
              />
            </div>

            <div className="border-t pt-4 space-y-3">
              <p className="text-sm font-bold text-gray-800 flex items-center gap-2">
                <Truck className="h-4 w-4 text-gray-500" />
                Tovar beruvchi ma'lumotlari
              </p>
              
              <div className="space-y-2">
                <Label className="text-xs text-gray-500">Tovar beruvchi</Label>
                <select
                  value={restockData.supplier}
                  onChange={(e) => setRestockData(d => ({ ...d, supplier: e.target.value }))}
                  className="w-full h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  data-testid="select-restock-supplier"
                >
                  <option value="">Tanlang...</option>
                  {(suppliersList || []).filter((s: any) => s.isActive).map((s: any) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label className="text-xs text-gray-500">To'lov usuli</Label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: "naqd", label: "Naqd", icon: Banknote },
                    { value: "nasiya", label: "Nasiya", icon: CreditCard },
                    { value: "plastik", label: "Plastik", icon: CreditCard },
                  ].map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRestockData(d => ({ ...d, supplierPaymentMethod: value }))}
                      className={cn(
                        "flex flex-col items-center gap-1 py-2.5 px-2 rounded-xl text-xs font-semibold transition-all border-2",
                        restockData.supplierPaymentMethod === value
                          ? "border-blue-500 bg-blue-50 text-blue-700 shadow-sm"
                          : "border-gray-200 bg-white text-gray-500 hover:border-gray-300"
                      )}
                      data-testid={`btn-payment-${value}`}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t pt-4 space-y-3">
              <p className="text-sm font-bold text-gray-800 flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-gray-500" />
                Narx ma'lumotlari
              </p>

              <div className="space-y-2">
                <Label className="text-xs text-gray-500">Valyuta</Label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: "uzs", label: "So'm (UZS)" },
                    { value: "usd", label: "Dollar (USD)" },
                  ].map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRestockData(d => ({
                        ...d,
                        supplierCurrency: value,
                        ...(value === "uzs" ? { supplierOriginalPrice: "", supplierCurrencyRate: "" } : {})
                      }))}
                      className={cn(
                        "py-2.5 px-3 rounded-xl text-sm font-semibold transition-all border-2",
                        restockData.supplierCurrency === value
                          ? "border-blue-500 bg-blue-50 text-blue-700 shadow-sm"
                          : "border-gray-200 bg-white text-gray-500 hover:border-gray-300"
                      )}
                      data-testid={`btn-currency-${value}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {restockData.supplierCurrency === "usd" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-gray-500">Dollar narxi</Label>
                    <div className="relative">
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={restockData.supplierOriginalPrice}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRestockData(d => ({
                            ...d,
                            supplierOriginalPrice: val,
                            costPrice: val && d.supplierCurrencyRate
                              ? (usdCostInUzs(val, d.supplierCurrencyRate) ?? "").toString()
                              : d.costPrice
                          }));
                        }}
                        className="h-10 pr-8"
                        data-testid="input-restock-usd-price"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 font-medium">$</span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-gray-500">Kurs (1$ = ? so'm)</Label>
                    <Input
                      type="number"
                      step="1"
                      placeholder="12800"
                      value={restockData.supplierCurrencyRate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRestockData(d => ({
                          ...d,
                          supplierCurrencyRate: val,
                          costPrice: d.supplierOriginalPrice && val
                            ? (usdCostInUzs(d.supplierOriginalPrice, val) ?? "").toString()
                            : d.costPrice
                        }));
                      }}
                      className="h-10"
                      data-testid="input-restock-rate"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-gray-500">Tan narxi (so'm)</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      step="1"
                      placeholder="0"
                      value={restockData.costPrice}
                      onChange={(e) => setRestockData(d => ({ ...d, costPrice: e.target.value }))}
                      className="h-10"
                      readOnly={restockData.supplierCurrency === "usd" && !!restockData.supplierOriginalPrice && !!restockData.supplierCurrencyRate}
                      data-testid="input-restock-cost-price"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-gray-500">Sotish narxi (so'm)</Label>
                  <Input
                    type="number"
                    step="1"
                    placeholder="0"
                    value={restockData.price}
                    onChange={(e) => setRestockData(d => ({ ...d, price: e.target.value }))}
                    className="h-10"
                    data-testid="input-restock-price"
                  />
                </div>
              </div>

              {restockData.costPrice && restockData.price && Number(restockData.price) > Number(restockData.costPrice) && (
                <div className="bg-green-50 rounded-xl p-3 border border-green-100 flex items-center justify-between">
                  <span className="text-xs text-green-600 font-medium">Foyda (1 dona)</span>
                  <span className="text-sm font-bold text-green-700">
                    +{(Number(restockData.price) - Number(restockData.costPrice)).toLocaleString()} so'm
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="px-6 py-4 border-t bg-gray-50 flex gap-3">
            <Button variant="outline" onClick={() => setRestockProduct(null)} className="flex-1" data-testid="btn-restock-cancel">
              Bekor qilish
            </Button>
            <Button onClick={handleRestock} className="flex-1 bg-blue-600 hover:bg-blue-700" data-testid="btn-restock-save">
              <PackagePlus className="h-4 w-4 mr-2" />
              Kirim qilish
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

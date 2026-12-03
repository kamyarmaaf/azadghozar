'use client';

import { useInputsChanged } from '@/hooks/use-inputs-changed';
import React, { useEffect, useRef, useState } from 'react';
import { Upload, Plus, X, Check, ChevronRight, ChevronLeft, Car, Settings, Shield, DollarSign, ImagePlus, Video, Play, Pause, Trash2, Film, Loader2 } from 'lucide-react';
import { useCatalogOptions } from '@/hooks/use-catalog-options';
import { brandLabel } from '@/lib/catalog-options';
import { toPersianNumber } from '@/lib/utils';
import {
  compressListingImages,
  formatFileSize,
  type CompressedListingImage,
} from '@/lib/image-compression';
import { useNavigation } from '@/stores/navigation';
import { useAuth } from '@/stores/auth';
import { ApiError, resolveMediaUrl } from '@/lib/api';
import { LISTING_VIDEO_ACCEPT, validateListingVideo } from '@/lib/listing-video';
import { getFreePlan, type FreePlan } from '@/lib/subscriptions/free-plan';
import {
  createVehicleListing,
  fetchVehicleListing,
  listingImageFileUrl,
  isListingPublicationExpired,
  updateVehicleListing,
  type ListingImage,
  type VehicleListing,
} from '@/lib/listing-api';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';

const steps = [
  { id: 1, title: 'اطلاعات عمومی', icon: Car, description: 'برند، مدل و سال ساخت' },
  { id: 2, title: 'مشخصات فنی', icon: Settings, description: 'موتور، گیربکس و سوخت' },
  { id: 3, title: 'وضعیت خودرو', icon: Shield, description: 'کارکرد و توضیحات' },
  { id: 4, title: 'قیمت، تصاویر و ویدیو', icon: DollarSign, description: 'قیمت، عکس، ویدیو و تماس' },
];

const plateTypes = [
  { value: 'free-zone', label: 'منطقه آزاد' },
  { value: 'temporary-import', label: 'واردات موقت' },
  { value: 'national', label: 'پلاک ملی' },
];

const carColors = [
  'سفید', 'مشکی', 'نقره‌ای', 'خاکستری', 'قرمز', 'آبی',
  'سبز', 'کرم', 'قهوه‌ای', 'طلایی', 'نارنجی', 'بنفش',
];

const transmissionOptions = ['اتوماتیک', 'دستی', 'سی‌وی‌تی', 'دوکلاچه'];
const fuelOptions = ['بنزینی', 'دیزلی', 'هیبریدی', 'برقی', 'هیبریدی پلاگین'];
const drivetrainOptions = ['جلو', 'عقب', 'دو دیفرانسیل', 'چهار چرخ متحرک'];
const conditionOptions = ['آکبند', 'در حد نو', 'کارکرده تمیز', 'سالم', 'نیاز به تعمیر'];
const bodyConditionOptions = ['بدون رنگ', 'یک لکه رنگ', 'چند لکه رنگ', 'دور رنگ', 'تمام رنگ', 'تصادفی'];
const chassisConditionOptions = ['سالم و پلمپ', 'ضربه جزئی', 'آسیب‌دیده'];
const engineConditionOptions = ['سالم', 'نیاز به سرویس', 'تعویض شده', 'نیاز به تعمیر'];
const ownershipOptions = ['سند به نام فروشنده', 'سند آماده انتقال', 'وکالتی', 'در رهن یا لیزینگ'];
const priceTypeOptions = [
  { value: 'fixed', label: 'قیمت قطعی' },
  { value: 'negotiable', label: 'قابل مذاکره' },
  { value: 'contact', label: 'تماس بگیرید' },
];
const contactPreferenceOptions = [
  { value: 'both', label: 'تماس و پیام در آزادگذر' },
  { value: 'phone', label: 'فقط تماس تلفنی' },
  { value: 'chat', label: 'فقط پیام در آزادگذر' },
];

const transmissionLabels: Record<string, string> = {
  manual: 'دستی', automatic: 'اتوماتیک', cvt: 'سی‌وی‌تی', dct: 'دوکلاچه',
};
const fuelLabels: Record<string, string> = {
  gasoline: 'بنزینی', diesel: 'دیزلی', hybrid: 'هیبریدی',
  electric: 'برقی', phev: 'هیبریدی پلاگین',
};
const drivetrainLabels: Record<string, string> = {
  fwd: 'جلو', rwd: 'عقب', '4wd': 'دو دیفرانسیل', awd: 'چهار چرخ متحرک',
};
const conditionLabels: Record<string, string> = {
  new: 'آکبند', like_new: 'در حد نو', clean_used: 'کارکرده تمیز',
  good: 'سالم', needs_repair: 'نیاز به تعمیر',
};
const bodyConditionLabels: Record<string, string> = {
  no_paint: 'بدون رنگ', one_spot: 'یک لکه رنگ', multiple_spots: 'چند لکه رنگ',
  around_paint: 'دور رنگ', full_paint: 'تمام رنگ', accident: 'تصادفی',
};
const chassisConditionLabels: Record<string, string> = {
  sealed: 'سالم و پلمپ', minor_damage: 'ضربه جزئی', damaged: 'آسیب‌دیده',
};
const engineConditionLabels: Record<string, string> = {
  healthy: 'سالم', needs_service: 'نیاز به سرویس', replaced: 'تعویض شده',
  needs_repair: 'نیاز به تعمیر',
};
const ownershipLabels: Record<string, string> = {
  owner: 'سند به نام فروشنده', ready: 'سند آماده انتقال',
  power_of_attorney: 'وکالتی', financed: 'در رهن یا لیزینگ',
};
const plateTypeLabels: Record<string, string> = {
  free_zone: 'free-zone', temporary_import: 'temporary-import', national: 'national',
};

const yearOptions = Array.from({ length: 25 }, (_, i) => toPersianNumber(new Date().getFullYear() - i));

const toAsciiDigits = (value: string) => value
  .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const digitsOnly = (value: string) => toAsciiDigits(value).replace(/\D/g, '');

const isValidContactNumber = (value: string) => {
  const digits = digitsOnly(value);
  return /^(?:98|0)?9\d{9}$/.test(digits) || /^0\d{9,10}$/.test(digits);
};

interface FormData {
  brand: string;
  model: string;
  trim: string;
  year: string;
  plateType: string;
  freeZone: string;
  province: string;
  city: string;
  color: string;
  bodyType: string;
  engine: string;
  transmission: string;
  fuelType: string;
  drivetrain: string;
  mileage: string;
  condition: string;
  bodyCondition: string;
  chassisCondition: string;
  engineCondition: string;
  insuranceMonths: string;
  ownershipStatus: string;
  description: string;
  price: string;
  originalPrice: string;
  priceType: string;
  tradePossible: string;
  contactNumber: string;
  contactPreference: string;
}

const initialForm: FormData = {
  brand: '', model: '', trim: '', year: '', plateType: '', freeZone: '', province: '', city: '', color: '', bodyType: '',
  engine: '', transmission: '', fuelType: '', drivetrain: '',
  mileage: '', condition: '', bodyCondition: '', chassisCondition: '', engineCondition: '',
  insuranceMonths: '', ownershipStatus: '', description: '', price: '', originalPrice: '', priceType: 'negotiable',
  tradePossible: 'no', contactNumber: '', contactPreference: 'both',
};

function listingToForm(listing: VehicleListing): FormData {
  return {
    brand: listing.brand_name,
    model: listing.model_name,
    trim: listing.trim_name,
    year: toPersianNumber(listing.production_year),
    plateType: plateTypeLabels[listing.plate_type] || listing.plate_type,
    freeZone: listing.free_zone,
    province: listing.province,
    city: listing.city,
    color: listing.color,
    bodyType: listing.body_type,
    engine: listing.engine_description,
    transmission: transmissionLabels[listing.transmission] || listing.transmission,
    fuelType: fuelLabels[listing.fuel_type] || listing.fuel_type,
    drivetrain: drivetrainLabels[listing.drivetrain] || listing.drivetrain,
    mileage: toPersianNumber(listing.mileage),
    condition: conditionLabels[listing.condition] || listing.condition_label,
    bodyCondition: bodyConditionLabels[listing.body_condition] || listing.body_condition_label,
    chassisCondition: chassisConditionLabels[listing.chassis_condition] || listing.chassis_condition_label,
    engineCondition: engineConditionLabels[listing.engine_condition] || listing.engine_condition_label,
    insuranceMonths: listing.insurance_months === null ? '' : String(listing.insurance_months),
    ownershipStatus: ownershipLabels[listing.ownership_status] || listing.ownership_status_label,
    description: listing.description,
    price: listing.price === null ? '' : toPersianNumber(listing.price.toLocaleString('en-US')),
    originalPrice: listing.original_price ? String(listing.original_price) : "",
    priceType: listing.price_type,
    tradePossible: listing.trade_possible ? 'yes' : 'no',
    contactNumber: listing.contact_number,
    contactPreference: listing.contact_preference,
  };
}

export function SellPage() {
  const listingId = useNavigation((state) => state.pageData?.vehicleId);
  const userId = useAuth((state) => state.currentUser?.id);
  return <SellForm key={String(userId) + ':' + String(listingId)} />;
}

function SellForm() {
  const { navigateTo, pageData } = useNavigation();
  const currentUser = useAuth((state) => state.currentUser);
  const requestedListingId = Number(pageData?.vehicleId);
  const editListingId = Number.isInteger(requestedListingId) && requestedListingId > 0
    ? requestedListingId
    : null;
  const [currentStep, setCurrentStep] = useState(1);
  const { brands, bodyTypes, loading: catalogLoading, error: catalogError, reload: reloadCatalog } = useCatalogOptions();
  const [form, setForm] = useState<FormData>(initialForm);
  const effectiveContactNumber = form.contactNumber || currentUser?.phoneNumber || '';
  const [uploadedImages, setUploadedImages] = useState<CompressedListingImage[]>([]);
  const [newCoverId, setNewCoverId] = useState<string | null>(null);
  const [existingImages, setExistingImages] = useState<ListingImage[]>([]);
  const uploadedImagesRef = useRef<CompressedListingImage[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [isCompressingImages, setIsCompressingImages] = useState(false);
  const [imageError, setImageError] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [existingVideoUrl, setExistingVideoUrl] = useState<string | null>(null);
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);
  const [videoDuration, setVideoDuration] = useState<string>('');
  const [isVideoUploading, setIsVideoUploading] = useState(false);
  const [videoError, setVideoError] = useState('');
  const videoInputRef = useRef<HTMLInputElement>(null);
  const videoValidationRef = useRef<AbortController | null>(null);
  const videoPreviewRef = useRef<string | null>(null);
  const secondVideoValidationRef = useRef<AbortController | null>(null);
  const secondVideoInputRef = useRef<HTMLInputElement>(null);
  const [isSecondVideoUploading, setIsSecondVideoUploading] = useState(false);
  const [secondVideoError, setSecondVideoError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submittedListingId, setSubmittedListingId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const compressionLock = useRef(false);
  const submissionKey = useRef<string | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [isLoadingListing, setIsLoadingListing] = useState(false);
  const [listingLoadError, setListingLoadError] = useState('');
  const [listingExpired, setListingExpired] = useState(false);
  const totalImageCount = existingImages.length + uploadedImages.length;
  const selectedNewCoverIndex = uploadedImages.findIndex(image => image.id === newCoverId);
  const [freePlan, setFreePlan] = useState<FreePlan | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [instantRequested, setInstantRequested] = useState(false);
  const [secondVideo, setSecondVideo] = useState<File | null>(null);
  const [existingSecondVideo, setExistingSecondVideo] = useState<string | null>(null);
  const [removeSecondVideo, setRemoveSecondVideo] = useState(false);
  const [planLoading, setPlanLoading] = useState(true);
  const [planError, setPlanError] = useState('');
  const planUserId = currentUser?.id;
  if (useInputsChanged([planUserId])) {
      setPlanLoading(Boolean(planUserId));
      setPlanError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    if (!planUserId) return;
    getFreePlan(controller.signal).then(setFreePlan).catch((error) => {
      if (!controller.signal.aborted) setPlanError(error instanceof Error ? error.message : 'دریافت پلن ناموفق بود.');
    }).finally(() => { if (!controller.signal.aborted) setPlanLoading(false); });
    return () => controller.abort();
  }, [planUserId]);
  const missingFinalRequirements = [
    !form.priceType || (form.priceType !== 'contact' && !digitsOnly(form.price))
      ? 'قیمت خودرو'
      : null,
    !isValidContactNumber(effectiveContactNumber) ? 'شماره تماس معتبر' : null,
    !form.contactPreference ? 'روش تماس' : null,
    totalImageCount < 5 ? `${toPersianNumber(5 - totalImageCount)} تصویر دیگر` : null,
  ].filter((item): item is string => Boolean(item));

  useEffect(() => {
    uploadedImagesRef.current = uploadedImages;
  }, [uploadedImages]);

  useEffect(() => () => {
    videoValidationRef.current?.abort();
    videoValidationRef.current = null;
    secondVideoValidationRef.current?.abort();
    secondVideoValidationRef.current = null;
    if (videoPreviewRef.current) URL.revokeObjectURL(videoPreviewRef.current);
    videoPreviewRef.current = null;
    uploadedImagesRef.current.forEach((image) => {
      URL.revokeObjectURL(image.previewUrl);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setUploadedImages((images) => {
        images.forEach((image) => URL.revokeObjectURL(image.previewUrl));
        return [];
      });
      setVideoPreview((preview) => {
        if (preview) URL.revokeObjectURL(preview);
        videoPreviewRef.current = null;
        return null;
      });
      setVideoFile(null);
      setVideoDuration('');
      submissionKey.current = null;
      setSubmitted(false);
      setSubmittedListingId(null);
      setSubmitError('');
      setCurrentStep(1);
      setNewCoverId(null);
      setListingExpired(false);

      if (!editListingId) {
        setIsLoadingListing(false);
        setForm(initialForm);
        setExistingImages([]);
        setExistingVideoUrl(null);
        setRemoveExistingVideo(false);
        setListingLoadError('');
        return;
      }

      setIsLoadingListing(true);
      setListingLoadError('');
      fetchVehicleListing(editListingId)
        .then((listing) => {
          if (cancelled) return;
          if (listing.auction_edit_locked) {
            setListingLoadError('این آگهی پیشنهاد مزایده دریافت کرده است؛ برای حفظ حقوق پیشنهاددهندگان، مشخصات، تصاویر و ویدئوهای آن قابل ویرایش نیستند.');
            return;
          }
          if (isListingPublicationExpired(listing)) {
            setListingExpired(true);
            setListingLoadError('مهلت نمایش این آگهی تمام شده است. برای انتشار دوباره، با سهمیهٔ معتبرِ پلن فعال یک آگهی جدید ثبت کنید.');
            return;
          }
          setForm(listingToForm(listing));
          setExistingImages(listing.image_files);
          setExistingVideoUrl(resolveMediaUrl(listing.video) || null);
          setExistingSecondVideo(resolveMediaUrl(listing.video2) || null);
          setCustomTitle(listing.custom_title || '');
          setInstantRequested(listing.requested_instant_sale || false);
          setRemoveExistingVideo(false);
        })
        .catch((error) => {
          if (cancelled) return;
          setListingLoadError(
            error instanceof Error ? error.message : 'دریافت اطلاعات آگهی انجام نشد.',
          );
        })
        .finally(() => {
          if (!cancelled) setIsLoadingListing(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editListingId]);

  const updateForm = (field: keyof FormData, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const canGoNext = () => {
    switch (currentStep) {
      case 1:
        return Boolean(
          form.brand && form.model.trim() && form.year && form.plateType
          && form.province.trim() && form.city.trim() && form.color && form.bodyType
          && (form.plateType !== 'free-zone' || form.freeZone.trim()),
        );
      case 2:
        return Boolean(form.transmission && form.fuelType && form.drivetrain);
      case 3:
        return Boolean(
          form.mileage.trim() && form.condition && form.bodyCondition
          && form.chassisCondition && form.engineCondition && form.ownershipStatus,
        );
      case 4:
        return Boolean(
          form.priceType && (form.priceType === 'contact' || digitsOnly(form.price).length > 0)
          && isValidContactNumber(effectiveContactNumber) && form.contactPreference
          && totalImageCount >= 5,
        );
      default: return false;
    }
  };

  const handleSubmit = async () => {
    if (submitLock.current || compressionLock.current || videoValidationRef.current || secondVideoValidationRef.current || isVideoUploading || isSecondVideoUploading || isLoadingListing || listingLoadError) return;
    if (!canGoNext() || totalImageCount > 10) return;
    if (!currentUser) {
      setSubmitError('برای ثبت آگهی ابتدا وارد حساب کاربری شوید.');
      return;
    }
    submitLock.current = true;
    submissionKey.current ||= crypto.randomUUID();
    setIsSubmitting(true);
    setSubmitError('');
    try {
      const input = {
        ...form,
        customTitle,
        requestedInstantSale: instantRequested,
        video2: secondVideo,
        removeVideo2: removeSecondVideo,
        submissionKey: submissionKey.current,
        contactNumber: effectiveContactNumber,
        images: uploadedImages,
        coverUploadIndex: selectedNewCoverIndex >= 0 ? selectedNewCoverIndex : undefined,
        video: videoFile,
      };
      const listing = editListingId
        ? await updateVehicleListing(editListingId, {
          ...input,
          retainedImageIds: existingImages.map((image) => image.id),
          removeVideo: removeExistingVideo,
        })
        : await createVehicleListing(input);
      setSubmittedListingId(listing.id);
      setSubmitted(true);
    } catch (error) {
      if (error instanceof ApiError && error.payload && typeof error.payload === 'object'
        && 'code' in error.payload && error.payload.code === 'listing_expired') {
        setListingExpired(true);
        setListingLoadError(error.message);
      }
      setSubmitError(error instanceof Error ? error.message : 'ثبت آگهی انجام نشد. دوباره تلاش کنید.');
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  };

  const addImages = async (files: File[]) => {
    if (compressionLock.current || submitLock.current) return;
    const remainingSlots = 10 - totalImageCount;
    if (remainingSlots <= 0) {
      setImageError('حداکثر ۱۰ تصویر می‌توانید اضافه کنید.');
      return;
    }
    compressionLock.current = true;
    setIsCompressingImages(true);
    setImageError('');
    try {
      const compressed = await compressListingImages(files, {
        maxFiles: remainingSlots,
        maxDimension: 1920,
        targetBytes: 1024 * 1024,
      });
      setUploadedImages((previous) => [...previous, ...compressed]);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'خطا در پردازش تصاویر');
    } finally {
      compressionLock.current = false;
      setIsCompressingImages(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    await addImages(files);
  };

  const removeImage = (index: number) => {
    if (submitLock.current) return;
    if (uploadedImages[index]?.id === newCoverId) setNewCoverId(null);
    setUploadedImages((previous) => {
      const image = previous[index];
      if (image) URL.revokeObjectURL(image.previewUrl);
      return previous.filter((_, imageIndex) => imageIndex !== index);
    });
  };

  const removeExistingImage = (imageId: number) => {
    if (submitLock.current) return;
    setExistingImages((images) => images.filter((image) => image.id !== imageId));
  };

  const cancelVideoValidation = (second = false) => {
    const validation = second ? secondVideoValidationRef : videoValidationRef;
    validation.current?.abort();
    validation.current = null;
    (second ? setIsSecondVideoUploading : setIsVideoUploading)(false);
    (second ? setSecondVideoError : setVideoError)('');
  };

  const handleVideoUpload = async (file: File, second = false) => {
    if (submitLock.current) return;
    const validation = second ? secondVideoValidationRef : videoValidationRef;
    validation.current?.abort();
    const controller = new AbortController();
    validation.current = controller;
    const setLoading = second ? setIsSecondVideoUploading : setIsVideoUploading;
    const setError = second ? setSecondVideoError : setVideoError;
    setLoading(true);
    setError('');
    try {
      const info = await validateListingVideo(file, { signal: controller.signal });
      if (controller.signal.aborted || validation.current !== controller) return;
      if (second) {
        setSecondVideo(file);
        setRemoveSecondVideo(false);
      } else {
        const previewUrl = URL.createObjectURL(file);
        if (videoPreviewRef.current) URL.revokeObjectURL(videoPreviewRef.current);
        videoPreviewRef.current = previewUrl;
        const mins = Math.floor(info.duration / 60);
        const secs = Math.floor(info.duration % 60);
        setVideoDuration(`${toPersianNumber(mins.toString().padStart(2, '0'))}:${toPersianNumber(secs.toString().padStart(2, '0'))}`);
        setVideoFile(file);
        setVideoPreview(previewUrl);
        setRemoveExistingVideo(false);
      }
    } catch (error) {
      if (!controller.signal.aborted && validation.current === controller) {
        setError(error instanceof Error ? error.message : 'خواندن ویدیو انجام نشد. فایل دیگری انتخاب کنید.');
      }
    } finally {
      if (validation.current === controller) {
        validation.current = null;
        setLoading(false);
      }
    }
  };

  const handleVideoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && !videoFile && !existingVideoUrl) {
      void handleVideoUpload(file);
    }
  };

  const removeVideo = () => {
    if (submitLock.current) return;
    cancelVideoValidation();
    if (videoPreviewRef.current) URL.revokeObjectURL(videoPreviewRef.current);
    videoPreviewRef.current = null;
    setVideoFile(null);
    setVideoPreview(null);
    if (existingVideoUrl) {
      setExistingVideoUrl(null);
      setRemoveExistingVideo(true);
    }
    setVideoDuration('');
  };

  if (!submitted && !listingLoadError && currentUser && (planLoading || planError || !freePlan?.active || (!editListingId && freePlan.remaining === 0))) {
    return <section dir="rtl" className="mx-auto max-w-xl px-4 py-20"><Card><CardContent className="space-y-4 p-6 text-center">
      <h1 className="text-xl font-bold">پلن ثبت آگهی</h1>
      <p role="status">{planLoading ? 'در حال بررسی پلن شما…' : planError || (!freePlan?.active ? 'برای ثبت آگهی، ابتدا یک پلن فعال کنید.' : freePlan.plan === 'gallery' ? 'سهمیه آگهی این دوره مصرف یا رزرو شده است. می‌توانید اعتبار اضافه بخرید یا تا دوره بعد صبر کنید.' : 'سهمیه یک آگهی این دوره مصرف یا رزرو شده است.')}</p>
      {!planLoading && (freePlan?.active && freePlan.plan === 'gallery' ? <Button onClick={() => navigateTo(currentUser.businessAccess?.kind === 'agency' ? 'agency-dashboard' : 'gallery-dashboard', { tab: 'subscription' })}>مشاهده اشتراک و خرید اعتبار اضافه</Button> : <Button onClick={() => navigateTo('tariffs')}>مشاهده تعرفه‌ها و فعال‌سازی پلن</Button>)}
      {freePlan?.ends_at && <p className="text-sm text-muted-foreground">پایان دوره: {new Date(freePlan.ends_at).toLocaleDateString('fa-IR')}</p>}
    </CardContent></Card></section>;
  }
  if (isLoadingListing) {
    return (
      <section className="min-h-[60vh] flex items-center justify-center">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          در حال دریافت اطلاعات آگهی...
        </div>
      </section>
    );
  }

  if (listingLoadError) {
    return (
      <section className="min-h-[60vh] flex items-center justify-center px-4">
        <Card className="w-full max-w-lg">
          <CardContent className="p-6 text-center space-y-4">
            <p role="alert" className="text-sm text-red-700">{listingLoadError}</p>
            {listingExpired && <Button onClick={() => navigateTo('sell')}>ثبت آگهی جدید</Button>}
            <Button variant="outline" onClick={() => navigateTo(currentUser?.dashboardPage || 'seller-dashboard')}>
              بازگشت به داشبورد
            </Button>
          </CardContent>
        </Card>
      </section>
    );
  }

  if (submitted) {
    return (
      <section className="min-h-screen bg-background flex items-center justify-center">
        <div className="container mx-auto px-4 py-20 text-center max-w-md">
          <div className="w-20 h-20 bg-success/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <Check className="size-10 text-success" />
          </div>
          <h1 className="text-2xl font-bold mb-3">
            {editListingId ? 'تغییرات آگهی ذخیره شد' : 'آگهی شما با موفقیت ثبت شد'}
          </h1>
          <p className="text-muted-foreground mb-6">
            {editListingId
              ? 'آگهی ویرایش‌شده دوباره در صف بررسی قرار گرفت و پس از تایید منتشر می‌شود.'
              : 'آگهی شما پس از بررسی و تایید توسط تیم آزاد گذر منتشر خواهد شد. معمولا بررسی در کمتر از ۲ ساعت انجام می‌شود.'}
          </p>
          {submittedListingId && (
            <p className="rounded-lg bg-muted px-4 py-3 text-sm mb-6">
              کد پیگیری آگهی: <strong>{toPersianNumber(submittedListingId)}</strong>
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button onClick={() => navigateTo('home')}>بازگشت به خانه</Button>
            <Button variant="outline" onClick={() => navigateTo(currentUser?.dashboardPage || 'buyer-dashboard')}>داشبورد من</Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-6 max-w-4xl">
        {freePlan?.professional && <Card className="mb-6"><CardContent className="space-y-4 p-5">
          <h2 className="font-bold text-[#183B56]">ابزارهای پلن حرفه‌ای</h2>
          <p className="text-sm text-muted-foreground">کامل‌بودن اطلاعات: {toPersianNumber(Math.round([form.brand, form.model, form.year, form.city, form.color, form.engine, form.mileage, form.description, form.priceType === 'contact' ? 'contact' : form.price, totalImageCount >= 5 ? 'images' : ''].filter(Boolean).length * 10))}٪ · این شاخص به معنی تأیید صحت یا کارشناسی خودرو نیست.</p>
          <Label htmlFor="professional-title">عنوان آگهی</Label><Input id="professional-title" maxLength={180} value={customTitle} onChange={e => setCustomTitle(e.target.value)} placeholder="عنوان قابل ویرایش آگهی" />
          <Button type="button" variant="outline" disabled={!form.brand || !form.model} onClick={() => setCustomTitle([form.brand, form.model, form.trim, form.year, form.city].filter(Boolean).join(' · ').slice(0, 180))}>پیشنهاد عنوان از مشخصات خودرو</Button>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={instantRequested} onChange={e => setInstantRequested(e.target.checked)} />درخواست نمایش در فروش فوری، پس از تأیید مدیر</label>
          <div className="space-y-2">
            <Label htmlFor="professional-video-two">ویدیوی دوم خودرو (اختیاری، حداکثر ۲۰۰ مگابایت)</Label>
            <Input id="professional-video-two" ref={secondVideoInputRef} type="file" accept={LISTING_VIDEO_ACCEPT} disabled={isSubmitting} aria-describedby={secondVideoError ? 'second-video-error' : undefined} onChange={e => {
              const file = e.target.files?.[0];
              e.currentTarget.value = '';
              if (file) void handleVideoUpload(file, true);
            }} />
            {isSecondVideoUploading && <div className="space-y-2"><p role="status" className="text-sm">در حال بررسی ویدیوی دوم...</p><Button type="button" size="sm" variant="outline" onClick={() => cancelVideoValidation(true)}>لغو بررسی ویدیوی دوم</Button></div>}
            {secondVideoError && <p id="second-video-error" role="alert" className="text-sm text-red-700">{secondVideoError}</p>}
            {secondVideo && <p className="text-xs">{secondVideo.name}</p>}
            {existingSecondVideo && !removeSecondVideo && !secondVideo && <video src={existingSecondVideo} controls preload="none" className="max-h-40 rounded-lg" />}
            {(secondVideo || existingSecondVideo) && <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={() => {
              if (submitLock.current) return;
              cancelVideoValidation(true);
              setSecondVideo(null); setRemoveSecondVideo(true);
              if (secondVideoInputRef.current) secondVideoInputRef.current.value = '';
            }}>حذف ویدیوی دوم</Button>}
          </div>
        </CardContent></Card>}
        {/* Breadcrumb */}
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink onClick={() => navigateTo('home')} className="cursor-pointer">خانه</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{editListingId ? 'ویرایش آگهی خودرو' : 'ثبت آگهی خودرو'}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <h1 className="text-2xl font-bold mb-2">
          {editListingId ? 'ویرایش آگهی خودرو' : 'ثبت آگهی خودرو'}
        </h1>
        <p className="text-muted-foreground text-sm mb-8">
          {editListingId
            ? 'اطلاعات را اصلاح کنید؛ پس از ذخیره، آگهی دوباره بررسی خواهد شد.'
            : 'اطلاعات خودروی خود را وارد کنید تا آگهی شما ثبت شود'}
        </p>

        {/* Progress Steps */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            {steps.map((step, index) => {
              const Icon = step.icon;
              const isActive = currentStep === step.id;
              const isCompleted = currentStep > step.id;
              return (
                <React.Fragment key={step.id}>
                  <div className="flex flex-col items-center gap-1.5 flex-1">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                      isCompleted ? 'bg-success text-white' :
                      isActive ? 'bg-brand text-white' :
                      'bg-muted text-muted-foreground'
                    }`}>
                      {isCompleted ? <Check className="size-5" /> : <Icon className="size-5" />}
                    </div>
                    <span className={`text-xs font-medium text-center hidden sm:block ${
                      isActive ? 'text-foreground' : 'text-muted-foreground'
                    }`}>{step.title}</span>
                  </div>
                  {index < steps.length - 1 && (
                    <div className={`h-0.5 flex-1 mb-6 sm:mb-5 transition-colors ${
                      isCompleted ? 'bg-success' : 'bg-border'
                    }`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
          <Progress value={(currentStep / steps.length) * 100} className="h-2" />
          <div className="flex justify-between mt-2">
            <span className="text-xs text-muted-foreground">مرحله {toPersianNumber(currentStep)} از {toPersianNumber(steps.length)}</span>
            <span className="text-xs text-muted-foreground">{steps[currentStep - 1].description}</span>
          </div>
        </div>

        {/* Step Content */}
        <Card className="py-0">
          <CardContent className="p-6 space-y-6">
            {/* Step 1: General Info */}
            {currentStep === 1 && (
              <div className="space-y-5 animate-fade-in-up">
                <div>
                  <h2 className="text-lg font-semibold mb-1">اطلاعات عمومی</h2>
                  <p className="text-sm text-muted-foreground">مشخصات اصلی خودروی خود را وارد کنید</p>
                </div>
                <Separator />
                {catalogLoading && <p role="status" className="text-sm">در حال دریافت برندها و انواع بدنه...</p>}
                {catalogError && <button type="button" className="text-sm text-destructive underline" onClick={reloadCatalog}>دریافت گزینه‌ها ناموفق بود؛ تلاش دوباره</button>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>برند خودرو <span className="text-destructive">*</span></Label>
                    <Select value={form.brand} onValueChange={(v) => updateForm('brand', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب برند" /></SelectTrigger>
                      <SelectContent>
                        {form.brand && !brands.some((b) => brandLabel(b) === form.brand) && <SelectItem value={form.brand}>{form.brand}</SelectItem>}
                        {brands.map((b) => <SelectItem key={b.id} value={brandLabel(b)}>{brandLabel(b)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>مدل خودرو <span className="text-destructive">*</span></Label>
                    <Input placeholder="مثلا: کلاس E" value={form.model} onChange={(e) => updateForm('model', e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>تیپ یا نسخه</Label>
                    <Input placeholder="مثلا: E 200 یا XSE" value={form.trim} onChange={(e) => updateForm('trim', e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>سال ساخت <span className="text-destructive">*</span></Label>
                    <Select value={form.year} onValueChange={(v) => updateForm('year', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب سال" /></SelectTrigger>
                      <SelectContent>
                        {yearOptions.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>نوع پلاک <span className="text-destructive">*</span></Label>
                    <Select value={form.plateType} onValueChange={(v) => updateForm('plateType', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب نوع پلاک" /></SelectTrigger>
                      <SelectContent>
                        {plateTypes.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {form.plateType === 'free-zone' && (
                    <div className="space-y-2">
                      <Label>نام منطقه آزاد <span className="text-destructive">*</span></Label>
                      <Input placeholder="مثلا: کیش، قشم یا اروند" value={form.freeZone} onChange={(e) => updateForm('freeZone', e.target.value)} />
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label>استان محل خودرو <span className="text-destructive">*</span></Label>
                    <Input placeholder="مثلا: هرمزگان" value={form.province} onChange={(e) => updateForm('province', e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>شهر محل خودرو <span className="text-destructive">*</span></Label>
                    <Input placeholder="مثلا: بندرعباس" value={form.city} onChange={(e) => updateForm('city', e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>رنگ خودرو <span className="text-destructive">*</span></Label>
                    <Select value={form.color} onValueChange={(v) => updateForm('color', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب رنگ" /></SelectTrigger>
                      <SelectContent>
                        {carColors.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>نوع بدنه <span className="text-destructive">*</span></Label>
                    <Select value={form.bodyType} onValueChange={(v) => updateForm('bodyType', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب نوع بدنه" /></SelectTrigger>
                      <SelectContent>
                        {form.bodyType && !bodyTypes.includes(form.bodyType) && <SelectItem value={form.bodyType}>{form.bodyType}</SelectItem>}
                        {bodyTypes.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Technical Specs */}
            {currentStep === 2 && (
              <div className="space-y-5 animate-fade-in-up">
                <div>
                  <h2 className="text-lg font-semibold mb-1">مشخصات فنی</h2>
                  <p className="text-sm text-muted-foreground">اطلاعات فنی موتور و گیربکس خودرو</p>
                </div>
                <Separator />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>حجم موتور</Label>
                    <Input placeholder="مثلا: ۲۰۰۰ سی‌سی توربو" value={form.engine} onChange={(e) => updateForm('engine', e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>گیربکس <span className="text-destructive">*</span></Label>
                    <Select value={form.transmission} onValueChange={(v) => updateForm('transmission', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب گیربکس" /></SelectTrigger>
                      <SelectContent>
                        {transmissionOptions.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>نوع سوخت <span className="text-destructive">*</span></Label>
                    <Select value={form.fuelType} onValueChange={(v) => updateForm('fuelType', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب سوخت" /></SelectTrigger>
                      <SelectContent>
                        {fuelOptions.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>سیستم انتقال قدرت <span className="text-destructive">*</span></Label>
                    <Select value={form.drivetrain} onValueChange={(v) => updateForm('drivetrain', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب سیستم" /></SelectTrigger>
                      <SelectContent>
                        {drivetrainOptions.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Condition */}
            {currentStep === 3 && (
              <div className="space-y-5 animate-fade-in-up">
                <div>
                  <h2 className="text-lg font-semibold mb-1">وضعیت خودرو</h2>
                  <p className="text-sm text-muted-foreground">کارکرد و وضعیت فعلی خودرو را مشخص کنید</p>
                </div>
                <Separator />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>کارکرد (کیلومتر) <span className="text-destructive">*</span></Label>
                    <Input
                      placeholder="مثلا: ۱۵۰۰۰"
                      value={form.mileage}
                      onChange={(e) => updateForm('mileage', e.target.value.replace(/[^0-9۰-۹٠-٩]/g, ''))}
                      inputMode="numeric"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>وضعیت خودرو <span className="text-destructive">*</span></Label>
                    <Select value={form.condition} onValueChange={(v) => updateForm('condition', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب وضعیت" /></SelectTrigger>
                      <SelectContent>
                        {conditionOptions.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>وضعیت بدنه و رنگ <span className="text-destructive">*</span></Label>
                    <Select value={form.bodyCondition} onValueChange={(v) => updateForm('bodyCondition', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب وضعیت بدنه" /></SelectTrigger>
                      <SelectContent>
                        {bodyConditionOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>وضعیت شاسی <span className="text-destructive">*</span></Label>
                    <Select value={form.chassisCondition} onValueChange={(v) => updateForm('chassisCondition', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب وضعیت شاسی" /></SelectTrigger>
                      <SelectContent>
                        {chassisConditionOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>وضعیت موتور <span className="text-destructive">*</span></Label>
                    <Select value={form.engineCondition} onValueChange={(v) => updateForm('engineCondition', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب وضعیت موتور" /></SelectTrigger>
                      <SelectContent>
                        {engineConditionOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>وضعیت سند <span className="text-destructive">*</span></Label>
                    <Select value={form.ownershipStatus} onValueChange={(v) => updateForm('ownershipStatus', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب وضعیت سند" /></SelectTrigger>
                      <SelectContent>
                        {ownershipOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>بیمه شخص ثالث باقی‌مانده</Label>
                    <Select value={form.insuranceMonths} onValueChange={(v) => updateForm('insuranceMonths', v)}>
                      <SelectTrigger className="w-full"><SelectValue placeholder="انتخاب تعداد ماه" /></SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: 13 }, (_, months) => (
                          <SelectItem key={months} value={String(months)}>
                            {months === 0 ? 'فاقد بیمه معتبر' : `${toPersianNumber(months)} ماه`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>توضیحات تکمیلی</Label>
                  <Textarea
                    placeholder="توضیحات کامل وضعیت خودرو، آپشن‌ها، سابقه تصادف، سرویس‌های انجام شده و هر اطلاعات مفید دیگر را بنویسید..."
                    className="min-h-32"
                    value={form.description}
                    onChange={(e) => updateForm('description', e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">توضیحات دقیق‌تر باعث فروش سریع‌تر خودرو می‌شود</p>
                </div>
              </div>
            )}

            {/* Step 4: Price, Images & Video */}
            {currentStep === 4 && (
              <div className="space-y-5 animate-fade-in-up">
                <div>
                  <h2 className="text-lg font-semibold mb-1">قیمت، تصاویر و ویدیو</h2>
                  <p className="text-sm text-muted-foreground">قیمت، تصاویر و ویدیوی خودرو را مشخص کنید</p>
                </div>
                <Separator />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>نحوه اعلام قیمت <span className="text-destructive">*</span></Label>
                    <Select value={form.priceType} onValueChange={(v) => updateForm('priceType', v)}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {priceTypeOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {form.priceType !== 'contact' && <div className="space-y-2"><Label htmlFor="original-price">قیمت قبل از تخفیف (اختیاری، تومان)</Label><Input id="original-price" inputMode="numeric" value={form.originalPrice} onChange={(e) => updateForm('originalPrice', e.target.value.replace(/[^0-9۰-۹٠-٩,٬]/g, ''))} /></div>}
                  {form.priceType !== 'contact' && (
                    <div className="space-y-2">
                      <Label>قیمت (تومان) <span className="text-destructive">*</span></Label>
                      <Input
                        placeholder="مثلا: ۱۲,۵۰۰,۰۰۰,۰۰۰"
                        value={form.price}
                        onChange={(e) => updateForm('price', e.target.value.replace(/[^0-9۰-۹٠-٩,٬]/g, ''))}
                        inputMode="numeric"
                      />
                      <p className="text-xs text-muted-foreground">قیمت را به تومان وارد کنید</p>
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label>امکان معاوضه</Label>
                    <Select value={form.tradePossible} onValueChange={(v) => updateForm('tradePossible', v)}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="no">ندارد</SelectItem>
                        <SelectItem value="yes">دارد</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>روش تماس ترجیحی <span className="text-destructive">*</span></Label>
                    <Select value={form.contactPreference} onValueChange={(v) => updateForm('contactPreference', v)}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {contactPreferenceOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>شماره تماس <span className="text-destructive">*</span></Label>
                    <Input
                      placeholder="مثلا: ۰۹۱۲۱۲۳۴۵۶۷"
                      value={effectiveContactNumber}
                      onChange={(e) => updateForm('contactNumber', e.target.value)}
                      dir="ltr"
                      inputMode="tel"
                    />
                    {effectiveContactNumber && !isValidContactNumber(effectiveContactNumber) && (
                      <p className="text-xs text-destructive">شماره تماس معتبر وارد کنید.</p>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>تصاویر خودرو <span className="text-destructive">*</span></Label>
                  <div
                    className="border-2 border-dashed border-border rounded-xl p-8 text-center hover:border-gold hover:bg-gold/5 transition-colors cursor-pointer"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDrop}
                    onClick={() => imageInputRef.current?.click()}
                  >
                    {isCompressingImages ? (
                      <>
                        <Upload className="size-12 mx-auto text-gold mb-3 animate-pulse" />
                        <p className="font-medium text-sm mb-1">در حال فشرده‌سازی تصاویر...</p>
                        <p className="text-xs text-muted-foreground">این کار روی دستگاه شما انجام می‌شود</p>
                      </>
                    ) : (
                      <>
                        <ImagePlus className="size-12 mx-auto text-muted-foreground/40 mb-3" />
                        <p className="font-medium text-sm mb-1">تصاویر را اینجا بکشید و رها کنید</p>
                        <p className="text-xs text-muted-foreground mb-3">یا کلیک کنید تا فایل انتخاب شود</p>
                        <div className="flex items-center justify-center gap-2 flex-wrap">
                          <Badge variant="secondary">
                            {toPersianNumber(totalImageCount)} از ۱۰ تصویر
                          </Badge>
                          <Badge variant="outline">WebP، حداکثر حدود ۱ مگابایت</Badge>
                        </div>
                      </>
                    )}
                  </div>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    hidden
                    onChange={(event) => {
                      void addImages(Array.from(event.target.files || []));
                    }}
                  />
                  {imageError && (
                    <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {imageError}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    حداقل ۵ تصویر لازم است؛ اکنون {toPersianNumber(totalImageCount)} تصویر دارید. تصاویر جدید به WebP تبدیل و ابعاد آن‌ها حداکثر ۱۹۲۰ پیکسل می‌شود.
                  </p>
                  {existingImages.length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-4">
                      {existingImages.map((image, idx) => (
                        <div key={image.id} data-listing-image-kind="existing" data-listing-image-id={image.id} className="relative group">
                          <div className="relative aspect-square rounded-lg overflow-hidden border">
                            <OptimizedImage src={listingImageFileUrl(image)} alt={`تصویر فعلی خودرو ${toPersianNumber(idx + 1)}`} fill sizes="(max-width: 640px) 33vw, 20vw" className="object-cover" />
                            {!newCoverId && idx === 0 && <Badge className="pointer-events-none absolute top-1 right-1 text-[10px] px-1 py-0">تصویر اصلی</Badge>}
                            <Badge variant="secondary" className="pointer-events-none absolute bottom-1 left-1 text-[9px] px-1 py-0">{formatFileSize(image.file_size)}</Badge>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeExistingImage(image.id)}
                            aria-label="حذف تصویر فعلی"
                            className="absolute -top-2 -left-2 z-10 size-7 sm:size-5 bg-destructive rounded-full flex items-center justify-center"
                          >
                            <X className="size-3 text-white" />
                          </button>
                          <div className="mt-2 flex justify-center gap-1">
                            <Button type="button" size="sm" variant="outline" className="h-6 px-1 text-[10px]" disabled={idx === 0 || isSubmitting} onClick={() => setExistingImages((items) => { const next = [...items]; [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]; return next; })}>قبلی</Button>
                            <Button type="button" size="sm" variant="outline" className="h-6 px-1 text-[10px]" disabled={idx === existingImages.length - 1 || isSubmitting} onClick={() => setExistingImages((items) => { const next = [...items]; [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]; return next; })}>بعدی</Button>
                          </div>
                          <Button type="button" size="sm" variant="outline" className="mt-1 h-7 w-full px-1 text-[10px]" aria-label={`انتخاب تصویر فعلی ${toPersianNumber(idx + 1)} به‌عنوان تصویر اصلی`} aria-pressed={!newCoverId && idx === 0} disabled={isSubmitting || (!newCoverId && idx === 0)} onClick={() => {
                            if (submitLock.current) return;
                            setNewCoverId(null);
                            setExistingImages(items => [image, ...items.filter(item => item.id !== image.id)]);
                          }}>{!newCoverId && idx === 0 ? 'کاور انتخاب‌شده' : 'انتخاب کاور'}</Button>
                        </div>
                      ))}
                    </div>
                  )}
                  {uploadedImages.length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-4">
                      {uploadedImages.map((image, idx) => (
                        <div key={image.id} data-listing-image-kind="new" data-listing-image-id={image.id} className="relative group">
                          <div className="relative aspect-square rounded-lg overflow-hidden border">
                            <OptimizedImage src={image.previewUrl} alt={`تصویر خودرو ${toPersianNumber(idx + 1)}`} fill sizes="(max-width: 640px) 33vw, 20vw" className="object-cover" />
                            {(newCoverId === image.id || (!newCoverId && existingImages.length === 0 && idx === 0)) && <Badge className="pointer-events-none absolute top-1 right-1 text-[10px] px-1 py-0">تصویر اصلی</Badge>}
                            <Badge variant="secondary" className="pointer-events-none absolute bottom-1 left-1 text-[9px] px-1 py-0">{formatFileSize(image.compressedBytes)}</Badge>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            aria-label="حذف تصویر جدید"
                            className="absolute -top-2 -left-2 z-10 size-7 sm:size-5 bg-destructive rounded-full flex items-center justify-center"
                          >
                            <X className="size-3 text-white" />
                          </button>
                          <div className="mt-2 flex justify-center gap-1">
                            <Button type="button" size="sm" variant="outline" className="h-6 px-1 text-[10px]" disabled={idx === 0 || isSubmitting} onClick={() => setUploadedImages((items) => { const next = [...items]; [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]; return next; })}>قبلی</Button>
                            <Button type="button" size="sm" variant="outline" className="h-6 px-1 text-[10px]" disabled={idx === uploadedImages.length - 1 || isSubmitting} onClick={() => setUploadedImages((items) => { const next = [...items]; [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]; return next; })}>بعدی</Button>
                          </div>
                          <Button type="button" size="sm" variant="outline" className="mt-1 h-7 w-full px-1 text-[10px]" aria-label={`انتخاب تصویر جدید ${toPersianNumber(idx + 1)} به‌عنوان تصویر اصلی`} aria-pressed={newCoverId === image.id || (!newCoverId && existingImages.length === 0 && idx === 0)} disabled={isSubmitting || newCoverId === image.id || (!newCoverId && existingImages.length === 0 && idx === 0)} onClick={() => {
                            if (!submitLock.current) setNewCoverId(image.id);
                          }}>{newCoverId === image.id || (!newCoverId && existingImages.length === 0 && idx === 0) ? 'کاور انتخاب‌شده' : 'انتخاب کاور'}</Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {/* Video Upload */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="listing-video">ویدیوی خودرو</Label>
                    <Badge variant="secondary" className="text-[10px]">اختیاری</Badge>
                  </div>
                  <input id="listing-video" ref={videoInputRef} type="file" className="sr-only" accept={LISTING_VIDEO_ACCEPT} disabled={isSubmitting} aria-describedby={videoError ? 'listing-video-error' : undefined} onChange={e => {
                    const file = e.target.files?.[0];
                    e.currentTarget.value = '';
                    if (file) void handleVideoUpload(file);
                  }} />
                  {!videoPreview && !existingVideoUrl && !isVideoUploading && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="انتخاب ویدیوی خودرو"
                      className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-gold hover:bg-gold/5 transition-colors cursor-pointer"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={handleVideoDrop}
                      onClick={() => videoInputRef.current?.click()}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); videoInputRef.current?.click(); } }}
                    >
                      <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-3">
                        <Video className="size-7 text-primary" />
                      </div>
                      <p className="font-medium text-sm mb-1">ویدیوی معرفی خودرو را آپلود کنید</p>
                      <p className="text-xs text-muted-foreground mb-3">
                        ویدیو را بکشید و رها کنید یا کلیک کنید تا فایل انتخاب شود
                      </p>
                      <div className="flex items-center justify-center gap-3 flex-wrap">
                        <Badge variant="outline" className="text-[10px]">
                          <Film className="size-3 ml-1" />
                          حداکثر ۲۰۰ مگابایت
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          MP4, WebM, MOV
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          <Video className="size-3 ml-1" />
                          ۱ ویدیو
                        </Badge>
                      </div>
                    </div>
                  )}
                  {isVideoUploading && (
                    <div className="border-2 border-dashed border-gold/50 rounded-xl p-8 text-center bg-gold/5">
                      <div className="w-14 h-14 rounded-full bg-gold/10 flex items-center justify-center mx-auto mb-3">
                        <Film className="size-7 text-gold animate-pulse" />
                      </div>
                      <p role="status" className="font-medium text-sm">در حال پردازش ویدیو...</p>
                      <p className="text-xs text-muted-foreground mt-1">لطفا صبر کنید</p>
                      <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => cancelVideoValidation()}>لغو بررسی ویدیو</Button>
                    </div>
                  )}
                  {videoError && <p id="listing-video-error" role="alert" className="text-sm text-red-700">{videoError}</p>}
                  {(videoPreview || existingVideoUrl) && !isVideoUploading && (
                    <div className="relative rounded-xl overflow-hidden border bg-black/5">
                      <div className="aspect-video">
                        <video
                          src={videoPreview || existingVideoUrl || undefined}
                          className="w-full h-full object-contain bg-black"
                          controls
                          preload="metadata"
                        />
                      </div>
                      <div className="absolute top-3 right-3 flex items-center gap-2">
                        {videoDuration && (
                          <Badge className="bg-black/70 text-white hover:bg-black/70 border-0 backdrop-blur-sm">
                            <Video className="size-3 ml-1" />
                            {videoDuration}
                          </Badge>
                        )}
                        {videoFile && (
                          <Badge className="bg-black/70 text-white hover:bg-black/70 border-0 backdrop-blur-sm">
                            {(videoFile.size / (1024 * 1024)).toFixed(1)} مگابایت
                          </Badge>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={removeVideo}
                        aria-label="حذف ویدیو"
                        className="absolute top-3 left-3 w-8 h-8 bg-destructive rounded-full flex items-center justify-center shadow-lg hover:bg-destructive/90 transition-colors"
                      >
                        <Trash2 className="size-4 text-white" />
                      </button>
                      <div className="p-3 bg-white flex items-center justify-between">
                        <div className="flex items-center gap-2 text-sm">
                          <Play className="size-4 text-primary" />
                          <span className="font-medium">{videoFile?.name || 'ویدیوی فعلی آگهی'}</span>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {videoFile ? 'ویدیو با موفقیت بارگذاری شد' : 'ویدیوی فعلی'}
                        </span>
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    آگهی‌هایی با ویدیو، تا ۴۰٪ بیشتر دیده می‌شوند
                  </p>
                </div>
              </div>
            )}

            {/* Navigation Buttons */}
            <Separator className="mt-2" />
            {submitError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {submitError}
              </p>
            )}
            {currentStep === 4 && missingFinalRequirements.length > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-6 text-amber-800">
                برای فعال‌شدن دکمه، این موارد را کامل کنید: {missingFinalRequirements.join('، ')}.
              </p>
            )}
            <div className="flex items-center justify-between pt-2">
              <Button
                variant="outline"
                onClick={() => setCurrentStep(Math.max(1, currentStep - 1))}
                disabled={currentStep === 1}
              >
                <ChevronRight className="size-4" />
                مرحله قبل
              </Button>
              {currentStep < steps.length ? (
                <Button
                  onClick={() => setCurrentStep(Math.min(steps.length, currentStep + 1))}
                  disabled={!canGoNext()}
                >
                  مرحله بعد
                  <ChevronLeft className="size-4" />
                </Button>
              ) : (
                <Button onClick={() => void handleSubmit()} disabled={!canGoNext() || isSubmitting || isCompressingImages || isVideoUploading || isSecondVideoUploading}>
                  {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                  {isSubmitting
                    ? 'در حال ذخیره...'
                    : editListingId ? 'ذخیره تغییرات' : 'ثبت آگهی'}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

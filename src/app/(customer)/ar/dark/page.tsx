import { DarkArHome } from "@/components/home/dark-ar-home";

type SearchParams = Promise<{ preview?: string | string[] }>;

export default function Page({ searchParams }: { searchParams?: SearchParams }) {
  return (
    <DarkArHome
      account="/ar/dark/account"
      orders="/ar/dark/orders"
      cart="/ar/dark/cart"
      categories="/ar/dark/categories"
      notifications="/ar/dark/inbox"
      previewSearchParams={searchParams}
    />
  );
}

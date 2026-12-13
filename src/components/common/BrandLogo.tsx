import React from 'react';

export const BRAND_LOGO_SRC = '/assets/aistudio/upadted_logo_64ee9ab9.png';
export const BRAND_FAVICON_SRC = '/assets/aistudio/favicon_d869ee8e.jpg';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'default' | 'on-dark';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'h-6 w-auto',
  sm: 'h-7 sm:h-8 w-auto',
  md: 'h-8 sm:h-10 w-auto',
  lg: 'h-10 sm:h-12 w-auto',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  variant = 'default',
  className = '',
}) => {
  const img = (
    <img
      src={BRAND_LOGO_SRC}
      alt="Autocraft Pro"
      className={`${SIZE_CLASSES[size]} object-contain select-none shrink-0 ${variant === 'default' ? className : ''}`}
      draggable={false}
    />
  );

  if (variant === 'on-dark') {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-lg bg-white px-2.5 py-1.5 shadow-xs shrink-0 ${className}`}
      >
        {img}
      </span>
    );
  }

  return img;
};

import React from 'react';
/* Shared responsive photo component for reviewed public-site images, including descriptive alt text and high-priority loading for the hero image. */

const photos = {
  'community-water-tank': [681, 908, 'Children and adults gathered around a beige water tank.'],
  'completed-sink': [800, 600, 'Concrete basin and counter outside a blue building.'],
  'education-1': [800, 600, 'Students in green uniforms seated in a classroom.'],
  'education-2': [800, 600, 'Students in green uniforms gathered outside with adults.'],
  'field-officers': [800, 1067, 'Two people in matching blue polos standing on a porch.'],
  'home-construction': [629, 839, 'Timber frame and stairs of a raised building.'],
  'home-repair-after': [800, 600, 'Raised blue house with a front porch and steps.'],
  'home-repair-before': [800, 600, 'Raised house with worn corrugated metal walls.'],
  'small-business-classes': [800, 600, 'People seated around tables in a wood-paneled room.'],
  'wash-station': [721, 962, 'Concrete wash basin beside a blue water tank.'],
  'water-tank-1': [741, 988, 'Group of people under timber framing beside a water tank.'],
  'water-tank-2': [622, 830, 'Children and adults gathered in front of a blue water tank.'],
  'water-tank-3': [800, 600, 'Two people in front of a beige water tank and concrete sink.'],
};

export const programPhotos = {
  education: 'education-2',
  'basic-needs': 'wash-station',
  livelihoods: 'small-business-classes',
};

export const programGalleries = {
  education: ['education-1', 'education-2'],
  'basic-needs': ['home-construction', 'completed-sink', 'water-tank-1', 'water-tank-2', 'water-tank-3', 'home-repair-before', 'home-repair-after'],
  livelihoods: ['small-business-classes'],
};

// Selects the reviewed responsive image sizes and supplies intrinsic dimensions and descriptive alternative text.
export default function PublicPhoto({ name, className, wide = false, hero = false }) {
  const [width, height, alt] = photos[name];
  const source = '/photos/' + name;
  // IS 403: photo-specific classes let CSS tune each slot without changing shared program mappings.
  return <picture className={[className, `photo-${name}`].filter(Boolean).join(' ')}>
    {wide && <source media={hero ? '(min-width: 621px)' : '(min-width: 901px)'} srcSet={source + '-1600.jpg'} />}
    <img
      src={source + '-800.jpg'}
      alt={alt}
      width={width}
      height={height}
      loading={hero ? undefined : 'lazy'}
      decoding={hero ? undefined : 'async'}
      fetchPriority={hero ? 'high' : undefined}
    />
  </picture>;
}
